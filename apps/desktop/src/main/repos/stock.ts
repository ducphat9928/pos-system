import type { ID, StockMovementType } from '@pos/shared-types';
import { getDb, getDeviceId, newSyncMeta, nowIso } from '../db/database';

export interface StockMovementInput {
  productId: ID;
  serialId?: ID | null;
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
      product_id, serial_id, type, qty_change, unit_cost, ref_id, note)
     VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
    input.productId, input.serialId ?? null, input.type, input.qtyChange, input.unitCost,
    input.refId ?? null, input.note ?? null,
  );
  db.prepare(
    `UPDATE products SET stock_qty = stock_qty + ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
     WHERE id = ?`,
  ).run(input.qtyChange, nowIso(), getDeviceId(), input.productId);
}
