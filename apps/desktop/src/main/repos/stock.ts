import type { ID, ProductSerial, SerialStatus, StockAdjustReason, StockMovement, StockMovementType } from '@pos/shared-types';
import type { LowStockItem } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, type SyncRow } from '../db/database';

export interface StockMovementInput {
  productId: ID;
  serialId?: ID | null;
  batchId?: ID | null;
  type: StockMovementType;
  /** Dương = nhập, âm = xuất. */
  qtyChange: number;
  unitCost: number;
  refId?: ID | null;
  note?: string | null;
  /** Phiếu điều chỉnh từ Kiểm kho. */
  reason?: StockAdjustReason | null;
}

/**
 * Ghi một phiếu xuất/nhập và cập nhật products.stock_qty.
 * Mọi thay đổi tồn kho phải đi qua hàm này để lịch sử kho luôn khớp số tồn.
 * Gọi bên trong transaction() của nơi gọi.
 */
export function createStockMovement(input: StockMovementInput): void {
  const db = getDb();
  const meta = newSyncMeta();
  db.prepare(
    `INSERT INTO stock_movements (id, created_at, updated_at, deleted_at, version, device_id,
      product_id, serial_id, batch_id, type, qty_change, unit_cost, ref_id, note, reason)
     VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
    input.productId, input.serialId ?? null, input.batchId ?? null, input.type, input.qtyChange, input.unitCost,
    input.refId ?? null, input.note ?? null, input.reason ?? null,
  );
  db.prepare(
    `UPDATE products SET stock_qty = stock_qty + ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
     WHERE id = ?`,
  ).run(input.qtyChange, nowIso(), getDeviceId(), input.productId);
}

interface MovementRow extends SyncRow {
  product_id: string;
  serial_id: string | null;
  batch_id: string | null;
  type: StockMovementType;
  qty_change: number;
  unit_cost: number;
  ref_id: string | null;
  note: string | null;
  reason: StockAdjustReason | null;
}

export function listStockHistory(productId: ID, limit = 100): StockMovement[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT}, product_id, serial_id, batch_id, type, qty_change, unit_cost, ref_id, note, reason
       FROM stock_movements WHERE product_id = ? AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(productId, Math.min(Math.max(1, limit), 1000)) as unknown as MovementRow[];
  return rows.map((r) => ({
    ...syncMetaFromRow(r),
    productId: r.product_id,
    serialId: r.serial_id,
    batchId: r.batch_id,
    type: r.type,
    qtyChange: r.qty_change,
    unitCost: r.unit_cost,
    refId: r.ref_id,
    note: r.note,
    reason: r.reason,
  }));
}

// ---------- Cảnh báo nhập hàng ----------

const SALES_WINDOW_DAYS = 30;
/** Gợi ý nhập đủ bán trong ngần này ngày. */
const REORDER_COVER_DAYS = 14;

/**
 * Sản phẩm đang bán, không phải dịch vụ, có tồn ≤ "Cảnh báo khi tồn ≤" — hết hàng / sắp hết trước.
 * Tốc độ bán lấy từ phiếu kho 30 ngày qua (bán trừ trả / huỷ) để ước số ngày còn đủ bán và gợi ý số lượng nhập.
 */
export function listLowStock(): LowStockItem[] {
  const since = new Date(Date.now() - SALES_WINDOW_DAYS * 86_400_000).toISOString();
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.name, p.sku, p.unit, p.stock_qty, p.min_stock_qty,
         COALESCE((SELECT -SUM(m.qty_change) FROM stock_movements m
                   WHERE m.product_id = p.id AND m.deleted_at IS NULL AND m.type IN ('sale', 'return') AND m.created_at >= ?), 0) AS sold
       FROM products p
       WHERE p.deleted_at IS NULL AND p.is_active = 1 AND p.is_service = 0 AND p.stock_qty <= p.min_stock_qty`,
    )
    .all(since) as { id: string; name: string; sku: string; unit: string; stock_qty: number; min_stock_qty: number; sold: number }[];
  return rows
    .map((r) => {
      const sold = Math.max(0, r.sold);
      const perDay = sold / SALES_WINDOW_DAYS;
      const stock = Math.max(0, r.stock_qty);
      const target = Math.max(r.min_stock_qty * 2, Math.ceil(perDay * REORDER_COVER_DAYS), 1);
      return {
        productId: r.id,
        productName: r.name,
        sku: r.sku,
        unit: r.unit,
        stockQty: r.stock_qty,
        minStockQty: r.min_stock_qty,
        sold30d: sold,
        daysLeft: perDay > 0 ? Math.floor(stock / perDay) : null,
        suggestedQty: Math.max(1, target - stock),
      };
    })
    .sort(
      (a, b) =>
        Number(a.stockQty > 0) - Number(b.stockQty > 0) ||
        (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) ||
        a.productName.localeCompare(b.productName, 'vi'),
    );
}

// ---------- Serial ----------

interface SerialRow extends SyncRow {
  product_id: string;
  serial: string;
  status: SerialStatus;
  cost_price: number;
  received_at: string;
  order_id: string | null;
}

const SERIAL_SELECT = `SELECT ${SYNC_SELECT}, product_id, serial, status, cost_price, received_at, order_id FROM product_serials`;

function serialFromRow(r: SerialRow): ProductSerial {
  return {
    ...syncMetaFromRow(r),
    productId: r.product_id,
    serial: r.serial,
    status: r.status,
    costPrice: r.cost_price,
    receivedAt: r.received_at,
    orderId: r.order_id,
  };
}

/** Serial lưu dạng IN HOA, bỏ khoảng trắng hai đầu (máy quét và gõ tay cho cùng kết quả). */
export function normalizeSerial(serial: string): string {
  return serial.trim().toUpperCase();
}

export function listSerials(productId: ID, status?: SerialStatus): ProductSerial[] {
  const rows = (
    status
      ? getDb()
          .prepare(`${SERIAL_SELECT} WHERE product_id = ? AND status = ? AND deleted_at IS NULL ORDER BY received_at, serial`)
          .all(productId, status)
      : getDb()
          .prepare(`${SERIAL_SELECT} WHERE product_id = ? AND deleted_at IS NULL ORDER BY received_at DESC, serial`)
          .all(productId)
  ) as unknown as SerialRow[];
  return rows.map(serialFromRow);
}

export function getSerial(id: ID): ProductSerial | null {
  const row = getDb().prepare(`${SERIAL_SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as SerialRow | undefined;
  return row ? serialFromRow(row) : null;
}

/** Tìm theo chuỗi serial; nếu trùng ở nhiều sản phẩm thì ưu tiên serial còn trong kho. */
export function findSerial(serial: string): ProductSerial | null {
  const row = getDb()
    .prepare(`${SERIAL_SELECT} WHERE serial = ? AND deleted_at IS NULL ORDER BY status = 'in_stock' DESC, received_at DESC LIMIT 1`)
    .get(normalizeSerial(serial)) as SerialRow | undefined;
  return row ? serialFromRow(row) : null;
}

/** Thêm serial vào kho. Gọi bên trong transaction(). */
export function insertSerial(productId: ID, serial: string, costPrice: number): ProductSerial {
  const meta = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO product_serials (id, created_at, updated_at, deleted_at, version, device_id,
        product_id, serial, status, cost_price, received_at, order_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, 'in_stock', ?, ?, NULL)`,
    )
    .run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, productId, serial, costPrice, meta.createdAt);
  return { ...meta, productId, serial, status: 'in_stock', costPrice, receivedAt: meta.createdAt, orderId: null };
}

/** Đổi trạng thái serial (bán, trả hàng, bảo hành). Gọi bên trong transaction(). */
export function setSerialStatus(id: ID, status: SerialStatus, orderId: ID | null): void {
  getDb()
    .prepare(
      `UPDATE product_serials SET status = ?, order_id = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
       WHERE id = ?`,
    )
    .run(status, orderId, nowIso(), getDeviceId(), id);
}
