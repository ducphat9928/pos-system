/**
 * Trả hàng cho đơn đã thanh toán (bước T).
 * - Trả một phần: từng dòng, số lượng ≤ số đã bán − số đã trả trước đó.
 * - Tiền hoàn mặc định = thành tiền dòng chia đều phần giảm giá cả đơn; sửa được (≤ phần còn có thể hoàn).
 * - Nhập lại kho (restock): phiếu kho "return" ref_id = phiếu trả; serial về "trong kho"; theo lô → về đúng lô đã trừ lúc bán.
 *   Hàng lỗi không nhập lại: serial chuyển "khách trả", không có phiếu kho. Dịch vụ không có kho.
 * - Hoàn tiền mặt / chuyển khoản → phiếu chi trong sổ thu chi (khoản mục "Hoàn tiền trả hàng").
 * - Báo cáo trừ tiền hoàn và giá vốn hàng nhập lại theo ngày trả (repos/reports.ts).
 * Đổi hàng = trả hàng + bán đơn mới.
 */
import type { ID } from '@pos/shared-types';
import type { OrderReturn, ReturnableItem, ReturnInput } from '@shared/ipc';
import { getDb, newSyncMeta, transaction } from '../db/database';
import { getLicenseState } from '../license';
import { createCashEntry } from './cashbook';
import { revokeForReturn } from './loyalty';
import { getOrder } from './orders';
import { getProduct } from './products';
import { getCurrentStaffId } from './staff';
import { createStockMovement, getSerial, setSerialStatus } from './stock';

const REFUND_CATEGORY = 'Hoàn tiền trả hàng';

function nextReturnCode(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}`;
  const key = `return_seq:${day}`;
  const db = getDb();
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1`).run(key);
  const { value } = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string };
  const lic = getLicenseState();
  const terminal = lic.status === 'active' && lic.claims.terminalNo ? String(lic.claims.terminalNo).padStart(2, '0') : '';
  return `TH${day}${terminal}${value.padStart(3, '0')}`;
}

/** Số đã trả của từng dòng đơn. */
function returnedQty(orderId: ID): Map<string, number> {
  const rows = getDb()
    .prepare(
      `SELECT ri.order_item_id AS id, SUM(ri.qty) AS qty FROM order_return_items ri JOIN order_returns r ON r.id = ri.return_id
       WHERE r.order_id = ? AND r.deleted_at IS NULL AND ri.deleted_at IS NULL GROUP BY ri.order_item_id`,
    )
    .all(orderId) as { id: string; qty: number }[];
  return new Map(rows.map((r) => [r.id, r.qty]));
}

function refundedAmount(orderId: ID): number {
  return (getDb().prepare('SELECT COALESCE(SUM(refund_amount), 0) AS n FROM order_returns WHERE order_id = ? AND deleted_at IS NULL').get(orderId) as { n: number }).n;
}

/** Các dòng còn trả được + tiền hoàn gợi ý mỗi đơn vị (đã chia giảm giá cả đơn). */
export function returnableItems(orderId: ID): ReturnableItem[] {
  const detail = getOrder(orderId);
  if (!detail) throw new Error('Không tìm thấy đơn hàng');
  const done = returnedQty(orderId);
  const { order } = detail;
  // Tỉ lệ sau giảm giá cả đơn: tổng đơn / tạm tính
  const ratio = order.subtotal > 0 ? order.total / order.subtotal : 0;
  return detail.items.map((i) => ({
    orderItemId: i.id,
    productId: i.productId,
    productName: i.productName,
    serialNumber: i.serialNumber,
    soldQty: i.qty,
    returnedQty: done.get(i.id) ?? 0,
    unitRefund: Math.round((i.lineTotal / i.qty) * ratio),
  }));
}

export function listReturns(orderId: ID): OrderReturn[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, code, created_at AS createdAt, refund_amount AS refundAmount, refund_method AS refundMethod, restock, reason
       FROM order_returns WHERE order_id = ? AND deleted_at IS NULL ORDER BY created_at`,
    )
    .all(orderId) as { id: string; code: string; createdAt: string; refundAmount: number; refundMethod: OrderReturn['refundMethod']; restock: number; reason: string | null }[];
  return rows.map((r) => ({
    ...r,
    restock: r.restock === 1,
    items: (
      db
        .prepare(
          `SELECT ri.qty, ri.refund_amount AS refundAmount, oi.product_name AS productName FROM order_return_items ri
           JOIN order_items oi ON oi.id = ri.order_item_id WHERE ri.return_id = ? AND ri.deleted_at IS NULL`,
        )
        .all(r.id) as { qty: number; refundAmount: number; productName: string }[]
    ).map((x) => ({ ...x })),
  }));
}

/** Nhập lại kho cho một dòng trả: đúng serial / đúng lô đã trừ lúc bán / theo số lượng. */
function restockLine(returnId: ID, orderId: ID, item: { productId: ID; serialId: ID | null }, qty: number, code: string): void {
  const product = getProduct(item.productId);
  if (!product || product.isService) return;
  const note = `Trả hàng ${code}`;
  if (item.serialId) {
    const serial = getSerial(item.serialId);
    createStockMovement({ productId: item.productId, serialId: item.serialId, type: 'return', qtyChange: 1, unitCost: serial?.costPrice ?? product.costPrice, refId: returnId, note });
    setSerialStatus(item.serialId, 'in_stock', null);
    return;
  }
  // Phiếu bán của đơn cho sản phẩm này (theo lô nếu có), trừ phần đã nhập lại ở các lần trả trước
  const sold = getDb()
    .prepare(
      `SELECT batch_id AS batchId, SUM(-qty_change) AS qty, MAX(unit_cost) AS unitCost FROM stock_movements
       WHERE ref_id = ? AND product_id = ? AND type = 'sale' AND deleted_at IS NULL GROUP BY batch_id ORDER BY batch_id IS NULL`,
    )
    .all(orderId, item.productId) as { batchId: string | null; qty: number; unitCost: number }[];
  const back = getDb()
    .prepare(
      `SELECT m.batch_id AS batchId, SUM(m.qty_change) AS qty FROM stock_movements m JOIN order_returns r ON r.id = m.ref_id
       WHERE r.order_id = ? AND m.product_id = ? AND m.type = 'return' AND m.deleted_at IS NULL GROUP BY m.batch_id`,
    )
    .all(orderId, item.productId) as { batchId: string | null; qty: number }[];
  const backMap = new Map(back.map((b) => [b.batchId, b.qty]));
  let left = qty;
  for (const part of sold) {
    if (left <= 0) break;
    const room = part.qty - (backMap.get(part.batchId) ?? 0);
    const take = Math.min(left, Math.max(0, room));
    if (take <= 0) continue;
    createStockMovement({ productId: item.productId, batchId: part.batchId, type: 'return', qtyChange: take, unitCost: part.unitCost, refId: returnId, note });
    left -= take;
  }
  // Không còn phiếu bán đối chiếu (dữ liệu cũ) → nhập theo giá vốn hiện tại
  if (left > 0) createStockMovement({ productId: item.productId, type: 'return', qtyChange: left, unitCost: product.costPrice, refId: returnId, note });
}

export function createReturn(input: ReturnInput): OrderReturn {
  if (!['cash', 'bank', 'none'].includes(input.refundMethod)) throw new Error('Hình thức hoàn tiền không hợp lệ');
  const lines = (input.items ?? []).filter((l) => l.qty > 0);
  if (!lines.length) throw new Error('Chọn ít nhất một mặt hàng để trả');

  return transaction(() => {
    const detail = getOrder(input.orderId);
    if (!detail) throw new Error('Không tìm thấy đơn hàng');
    if (detail.order.status !== 'paid') throw new Error('Chỉ trả hàng cho đơn đã thanh toán');
    const returnable = new Map(returnableItems(input.orderId).map((r) => [r.orderItemId, r]));
    const itemById = new Map(detail.items.map((i) => [i.id, i]));

    const prepared = lines.map((l) => {
      const r = returnable.get(l.orderItemId);
      const item = itemById.get(l.orderItemId);
      if (!r || !item) throw new Error('Dòng hàng không thuộc đơn này');
      if (!Number.isInteger(l.qty) || l.qty > r.soldQty - r.returnedQty) {
        throw new Error(`"${r.productName}" chỉ còn trả được ${r.soldQty - r.returnedQty}`);
      }
      // "Không hoàn tiền" (hàng lỗi do khách, đổi hàng bù trừ…) → phiếu trả ghi 0đ
      const refund = input.refundMethod === 'none' ? 0 : (l.refundAmount ?? r.unitRefund * l.qty);
      if (!Number.isInteger(refund) || refund < 0) throw new Error('Tiền hoàn không hợp lệ');
      return { line: l, item, refund };
    });
    const total = prepared.reduce((s, p) => s + p.refund, 0);
    const canRefund = detail.order.total - refundedAmount(input.orderId);
    if (total > canRefund) throw new Error(`Tiền hoàn vượt số còn có thể hoàn của đơn (${canRefund.toLocaleString('vi-VN')}đ)`);

    const db = getDb();
    const meta = newSyncMeta();
    const code = nextReturnCode();
    const refundMethod = total > 0 ? input.refundMethod : 'none';
    db.prepare(
      `INSERT INTO order_returns (id, created_at, updated_at, deleted_at, version, device_id, order_id, code, refund_amount, refund_method, restock, reason, staff_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, input.orderId, code, total, refundMethod, input.restock ? 1 : 0, input.reason?.trim() || null, getCurrentStaffId());
    const insertItem = db.prepare(
      `INSERT INTO order_return_items (id, created_at, updated_at, deleted_at, version, device_id, return_id, order_item_id, product_id, qty, refund_amount)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of prepared) {
      const m = newSyncMeta();
      insertItem.run(m.id, m.createdAt, m.updatedAt, m.deviceId, meta.id, p.item.id, p.item.productId, p.line.qty, p.refund);
      if (input.restock) restockLine(meta.id, input.orderId, p.item, p.line.qty, code);
      else if (p.item.serialId) setSerialStatus(p.item.serialId, 'returned', null);
    }
    if (refundMethod !== 'none') {
      createCashEntry({
        type: 'expense',
        amount: total,
        category: REFUND_CATEGORY,
        method: refundMethod === 'bank' ? 'bank' : 'cash',
        note: `${code} · trả hàng đơn ${detail.order.code}${input.reason?.trim() ? ` · ${input.reason.trim()}` : ''}`,
      });
    }
    // Khách thân thiết: thu lại điểm đã cộng cho phần tiền được hoàn
    revokeForReturn(input.orderId, total, code);
    return listReturns(input.orderId).find((r) => r.id === meta.id)!;
  });
}
