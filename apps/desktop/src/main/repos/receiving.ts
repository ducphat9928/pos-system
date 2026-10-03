import type { StockReceiveInput, StockReceiveResult } from '@shared/ipc';
import { getDb, getDeviceId, nowIso, transaction } from '../db/database';
import { getProduct } from './products';
import { findOrCreateBatch, normalizeExpiry } from './batches';
import { createStockMovement, insertSerial, normalizeSerial } from './stock';

const MAX_QTY = 100_000;

/** Nhập kho (phiếu nhập hàng từ nhà cung cấp). */
export function receiveStock(input: StockReceiveInput): StockReceiveResult {
  if (!Number.isInteger(input.unitCost) || input.unitCost < 0) throw new Error('Giá nhập phải là số nguyên không âm');
  const note = input.note?.trim() || null;

  return transaction(() => {
    const product = getProduct(input.productId);
    if (!product) throw new Error('Không tìm thấy sản phẩm');
    if (product.isService) throw new Error('Dịch vụ không cần nhập kho');

    let receivedQty: number;
    if (product.trackingMode === 'quantity') {
      const qty = input.qty ?? 0;
      if (!Number.isInteger(qty) || qty <= 0 || qty > MAX_QTY) throw new Error('Số lượng nhập phải là số nguyên dương');
      // Sản phẩm theo lô: phiếu nhập gắn lô (cùng số lô + hạn dùng thì cộng vào lô cũ)
      const batchId = product.trackBatches
        ? findOrCreateBatch(product.id, input.batchNo?.trim().toUpperCase() || null, normalizeExpiry(input.expiryDate), input.unitCost)
        : null;
      createStockMovement({ productId: product.id, batchId, type: 'purchase', qtyChange: qty, unitCost: input.unitCost, note });
      receivedQty = qty;
    } else {
      const serials = (input.serials ?? []).map(normalizeSerial).filter(Boolean);
      if (serials.length === 0) throw new Error('Nhập ít nhất một serial');
      if (serials.length > MAX_QTY) throw new Error('Quá nhiều serial trong một lần nhập');

      const seen = new Set<string>();
      const dupInput = serials.filter((s) => (seen.has(s) ? true : (seen.add(s), false)));
      if (dupInput.length) throw new Error(`Serial bị lặp trong danh sách: ${[...new Set(dupInput)].join(', ')}`);

      const existsStmt = getDb().prepare(
        'SELECT 1 FROM product_serials WHERE product_id = ? AND serial = ? AND deleted_at IS NULL',
      );
      const existing = serials.filter((s) => existsStmt.get(product.id, s));
      if (existing.length) throw new Error(`Serial đã có trong hệ thống: ${existing.join(', ')}`);

      for (const s of serials) {
        const row = insertSerial(product.id, s, input.unitCost);
        createStockMovement({
          productId: product.id,
          serialId: row.id,
          type: 'purchase',
          qtyChange: 1,
          unitCost: input.unitCost,
          note,
        });
      }
      receivedQty = serials.length;
    }

    if (input.updateCostPrice && input.unitCost !== product.costPrice) {
      getDb()
        .prepare(
          'UPDATE products SET cost_price = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ?',
        )
        .run(input.unitCost, nowIso(), getDeviceId(), product.id);
    }

    return { product: getProduct(product.id)!, receivedQty };
  });
}
