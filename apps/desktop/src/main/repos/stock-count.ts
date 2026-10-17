/**
 * Kiểm kho (phiếu điều chỉnh): người dùng nhập SỐ ĐẾM THỰC TẾ, máy ghi phiếu `adjustment` bằng phần chênh lệch.
 * Không sửa thẳng products.stock_qty — tồn kho = tổng phiếu kho, sửa thẳng sẽ lệch lịch sử và bị ghi đè khi đồng bộ.
 * - Theo số lượng: một phiếu ± chênh lệch.
 * - Theo lô: mỗi lô một phiếu (hàng tồn từ trước khi bật quản lý lô = dòng batchId null).
 * - Theo serial: serial đếm không thấy → Thất lạc (−1); serial Thất lạc tìm lại được → Trong kho (+1).
 * Thu ngân không được điều chỉnh kho.
 */
import type { ID, StockAdjustReason } from '@pos/shared-types';
import type { StockCountInput, StockCountResult } from '@shared/ipc';
import { getDb, transaction } from '../db/database';
import { currentUser } from '../license';
import { getProduct } from './products';
import { createStockMovement, getSerial, setSerialStatus, type StockMovementInput } from './stock';

const MAX_QTY = 100_000;
const REASONS: ReadonlySet<StockAdjustReason> = new Set(['count', 'damaged', 'lost', 'expired', 'other']);

function checkCounted(n: number): void {
  if (!Number.isInteger(n) || n < 0 || n > MAX_QTY) throw new Error('Số đếm thực tế phải là số nguyên từ 0 trở lên');
}

/** Số còn của một lô (tổng phiếu kho của lô) và giá vốn lô; null nếu lô không thuộc sản phẩm. */
function batchStock(productId: ID, batchId: ID): { remaining: number; cost: number } | null {
  const db = getDb();
  const b = db.prepare('SELECT cost_price FROM product_batches WHERE id = ? AND product_id = ? AND deleted_at IS NULL').get(batchId, productId) as
    | { cost_price: number }
    | undefined;
  if (!b) return null;
  const r = db.prepare('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_movements WHERE batch_id = ? AND deleted_at IS NULL').get(batchId) as {
    n: number;
  };
  return { remaining: r.n, cost: b.cost_price };
}

/** Hàng không gắn lô của sản phẩm theo lô (tồn từ trước khi bật quản lý lô). */
function unbatchedStock(productId: ID): number {
  const r = getDb()
    .prepare('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_movements WHERE product_id = ? AND batch_id IS NULL AND deleted_at IS NULL')
    .get(productId) as { n: number };
  return r.n;
}

export function countStock(input: StockCountInput): StockCountResult {
  if (currentUser()?.role === 'cashier') throw new Error('Chỉ chủ cửa hàng / quản lý được điều chỉnh kho');
  if (!REASONS.has(input.reason)) throw new Error('Chọn lý do điều chỉnh');
  const note = input.note?.trim() || null;

  return transaction(() => {
    const product = getProduct(input.productId);
    if (!product) throw new Error('Không tìm thấy sản phẩm');
    if (product.isService) throw new Error('Dịch vụ không có tồn kho');

    let qtyChange = 0;
    let valueChange = 0;
    let movements = 0;
    const adjust = (m: Omit<StockMovementInput, 'type' | 'productId' | 'reason' | 'note'>) => {
      createStockMovement({ ...m, productId: product.id, type: 'adjustment', reason: input.reason, note });
      qtyChange += m.qtyChange;
      valueChange += m.qtyChange * m.unitCost;
      movements++;
    };

    if (product.trackingMode === 'serial') {
      const missing = input.missingSerialIds ?? [];
      const found = input.foundSerialIds ?? [];
      if (new Set([...missing, ...found]).size !== missing.length + found.length) throw new Error('Serial bị chọn trùng');
      for (const [ids, from, to, delta] of [
        [missing, 'in_stock', 'lost', -1],
        [found, 'lost', 'in_stock', 1],
      ] as const) {
        for (const id of ids) {
          const s = getSerial(id);
          if (!s || s.productId !== product.id) throw new Error('Không tìm thấy serial');
          if (s.status !== from) throw new Error(`Serial ${s.serial} ${from === 'in_stock' ? 'không còn trong kho' : 'không ở trạng thái Thất lạc'}`);
          setSerialStatus(id, to, null);
          adjust({ serialId: id, qtyChange: delta, unitCost: s.costPrice });
        }
      }
    } else if (product.trackBatches) {
      const lines = input.batches ?? [];
      if (new Set(lines.map((l) => l.batchId)).size !== lines.length) throw new Error('Lô bị nhập trùng');
      for (const l of lines) {
        checkCounted(l.counted);
        const cur = l.batchId ? batchStock(product.id, l.batchId) : { remaining: unbatchedStock(product.id), cost: product.costPrice };
        if (!cur) throw new Error('Không tìm thấy lô hàng');
        const diff = l.counted - cur.remaining;
        if (diff !== 0) adjust({ batchId: l.batchId, qtyChange: diff, unitCost: cur.cost });
      }
    } else {
      if (input.counted === undefined) throw new Error('Nhập số đếm thực tế');
      checkCounted(input.counted);
      const diff = input.counted - product.stockQty;
      if (diff !== 0) adjust({ qtyChange: diff, unitCost: product.costPrice });
    }

    if (movements === 0) throw new Error('Số đếm khớp tồn kho — không có gì để điều chỉnh');
    return { product: getProduct(product.id)!, qtyChange, valueChange, movements };
  });
}
