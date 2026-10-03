import type { ID, ProductSerial, SerialStatus, StockMovement, StockMovementType } from '@pos/shared-types';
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
      product_id, serial_id, batch_id, type, qty_change, unit_cost, ref_id, note)
     VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
    input.productId, input.serialId ?? null, input.batchId ?? null, input.type, input.qtyChange, input.unitCost,
    input.refId ?? null, input.note ?? null,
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
}

export function listStockHistory(productId: ID, limit = 100): StockMovement[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT}, product_id, serial_id, batch_id, type, qty_change, unit_cost, ref_id, note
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
  }));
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
