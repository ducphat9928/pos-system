import type { SQLInputValue } from 'node:sqlite';
import type { ID, Product, TrackingMode } from '@pos/shared-types';
import type { InitialBatchInput, ProductInput, ProductQuery } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';
import { assertCanAddProduct, requireFeature } from '../license';
import { findOrCreateBatch, normalizeExpiry } from './batches';
import { createStockMovement } from './stock';

interface ProductRow extends SyncRow {
  sku: string;
  barcode: string | null;
  name: string;
  category_id: string | null;
  brand: string | null;
  unit: string;
  cost_price: number;
  sale_price: number;
  tracking_mode: TrackingMode;
  warranty_months: number;
  stock_qty: number;
  min_stock_qty: number;
  is_active: number;
  specs: string;
  track_batches: number;
  image: string | null;
  is_service: number;
  pinned: number;
  expiry_warn_days: number | null;
  nearest_expiry: string | null;
}

/** Hạn dùng sớm nhất trong các lô còn hàng (sản phẩm theo lô). */
const NEAREST_EXPIRY = `CASE WHEN track_batches = 1 THEN (SELECT MIN(b.expiry_date) FROM product_batches b
  WHERE b.product_id = products.id AND b.deleted_at IS NULL
    AND (SELECT COALESCE(SUM(m.qty_change), 0) FROM stock_movements m WHERE m.batch_id = b.id AND m.deleted_at IS NULL) > 0) END`;

const SELECT = `SELECT ${SYNC_SELECT}, sku, barcode, name, category_id, brand, unit, cost_price, sale_price,
  tracking_mode, warranty_months, stock_qty, min_stock_qty, is_active, specs, track_batches, image, is_service, pinned,
  expiry_warn_days, ${NEAREST_EXPIRY} AS nearest_expiry FROM products`;

function fromRow(row: ProductRow): Product {
  return {
    ...syncMetaFromRow(row),
    sku: row.sku,
    barcode: row.barcode,
    name: row.name,
    categoryId: row.category_id,
    brand: row.brand,
    unit: row.unit,
    costPrice: row.cost_price,
    salePrice: row.sale_price,
    trackingMode: row.tracking_mode,
    warrantyMonths: row.warranty_months,
    stockQty: row.stock_qty,
    minStockQty: row.min_stock_qty,
    isActive: row.is_active === 1,
    specs: JSON.parse(row.specs) as Record<string, string>,
    trackBatches: row.track_batches === 1,
    expiryWarnDays: row.expiry_warn_days,
    nearestExpiry: row.nearest_expiry,
    image: row.image,
    isService: row.is_service === 1,
    pinned: row.pinned === 1,
  };
}

/** Chuẩn hoá + kiểm tra dữ liệu từ renderer (không tin dữ liệu qua IPC). */
function normalize(input: ProductInput): ProductInput {
  const trim = (s: string | null) => (s?.trim() ? s.trim() : null);
  const out: ProductInput = {
    ...input,
    sku: input.sku.trim().toUpperCase(),
    barcode: trim(input.barcode),
    name: input.name.trim(),
    brand: trim(input.brand),
    unit: input.unit.trim() || 'cái',
    isService: input.trackingMode === 'quantity' && input.isService === true,
    trackBatches: input.trackingMode === 'quantity' && input.isService !== true && input.trackBatches === true,
    pinned: input.pinned === true,
    expiryWarnDays: input.expiryWarnDays ?? null,
  };
  if (!out.trackBatches) out.expiryWarnDays = null;
  if (out.expiryWarnDays !== null && (!Number.isInteger(out.expiryWarnDays) || out.expiryWarnDays! < 1 || out.expiryWarnDays! > 365)) {
    throw new Error('Số ngày cảnh báo hạn dùng phải từ 1 đến 365');
  }
  if (!out.sku) throw new Error('Mã SKU không được để trống');
  if (!out.name) throw new Error('Tên sản phẩm không được để trống');
  if (out.trackingMode !== 'quantity' && out.trackingMode !== 'serial') throw new Error('Kiểu quản lý kho không hợp lệ');
  for (const [label, v] of [
    ['Giá nhập', out.costPrice],
    ['Giá bán', out.salePrice],
    ['Số tháng bảo hành', out.warrantyMonths],
    ['Tồn kho tối thiểu', out.minStockQty],
  ] as const) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`${label} phải là số nguyên không âm`);
  }
  return out;
}

function assertUnique(input: ProductInput, exceptId: ID | null): void {
  const db = getDb();
  const sku = db
    .prepare('SELECT name FROM products WHERE sku = ? AND deleted_at IS NULL AND id IS NOT ?')
    .get(input.sku, exceptId) as { name: string } | undefined;
  if (sku) throw new Error(`Mã SKU "${input.sku}" đã được dùng cho "${sku.name}"`);
  if (input.barcode) {
    const bc = db
      .prepare('SELECT name FROM products WHERE barcode = ? AND deleted_at IS NULL AND id IS NOT ?')
      .get(input.barcode, exceptId) as { name: string } | undefined;
    if (bc) throw new Error(`Mã vạch "${input.barcode}" đã được dùng cho "${bc.name}"`);
  }
}

export function listProducts(query: ProductQuery = {}): Product[] {
  const where = ['deleted_at IS NULL'];
  const params: SQLInputValue[] = [];
  if (!query.includeInactive) where.push('is_active = 1');
  if (query.categoryId !== undefined) {
    where.push('category_id IS ?');
    params.push(query.categoryId);
  }
  const search = query.search?.trim();
  let order = 'name COLLATE NOCASE';
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(name LIKE ? ESCAPE '\\' OR sku LIKE ? ESCAPE '\\' OR barcode = ?)");
    params.push(like, like, search);
    // Khớp chính xác mã vạch/SKU (máy quét) lên đầu.
    order = `(barcode = ? OR sku = ?) DESC, ${order}`;
    params.push(search, search.toUpperCase());
  }
  const rows = getDb()
    .prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 500`)
    .all(...params) as unknown as ProductRow[];
  return rows.map(fromRow);
}

export function getProduct(id: ID): Product | null {
  const row = getDb().prepare(`${SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as ProductRow | undefined;
  return row ? fromRow(row) : null;
}

export function createProduct(raw: ProductInput, initialQty = 0, initialBatch: InitialBatchInput | null = null): Product {
  const input = normalize(raw);
  if (!Number.isInteger(initialQty) || initialQty < 0) throw new Error('Tồn kho ban đầu phải là số nguyên không âm');
  if (input.trackingMode === 'serial' && initialQty > 0) {
    throw new Error('Sản phẩm quản lý theo serial phải nhập kho bằng từng serial, không nhập số lượng');
  }
  if (input.trackingMode === 'serial') requireFeature('serialTracking', 'Quản lý serial/IMEI có ở gói Bán lẻ Nâng cao');
  if (input.trackBatches) requireFeature('batchExpiry', 'Quản lý lô / hạn dùng có ở gói Bán lẻ Nâng cao');
  if (input.isService && initialQty > 0) throw new Error('Dịch vụ không có tồn kho');
  // Theo lô: tồn ban đầu thành một lô, bắt buộc có hạn dùng
  const batch = input.trackBatches && initialQty > 0 ? { expiryDate: normalizeExpiry(initialBatch?.expiryDate), batchNo: initialBatch?.batchNo?.trim() || null } : null;
  return transaction(() => {
    assertCanAddProduct((getDb().prepare('SELECT COUNT(*) AS n FROM products WHERE deleted_at IS NULL').get() as { n: number }).n);
    assertUnique(input, null);
    const meta = newSyncMeta();
    getDb()
      .prepare(
        `INSERT INTO products (id, created_at, updated_at, deleted_at, version, device_id,
          sku, barcode, name, category_id, brand, unit, cost_price, sale_price, tracking_mode,
          warranty_months, stock_qty, min_stock_qty, is_active, specs, track_batches, is_service, pinned, expiry_warn_days)
         VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
        input.sku, input.barcode, input.name, input.categoryId, input.brand, input.unit,
        input.costPrice, input.salePrice, input.trackingMode, input.warrantyMonths,
        input.minStockQty, input.isActive ? 1 : 0, JSON.stringify(input.specs ?? {}), input.trackBatches ? 1 : 0,
        input.isService ? 1 : 0, input.pinned ? 1 : 0, input.expiryWarnDays ?? null,
      );
    if (initialQty > 0) {
      createStockMovement({
        productId: meta.id,
        batchId: batch ? findOrCreateBatch(meta.id, batch.batchNo, batch.expiryDate, input.costPrice) : null,
        type: 'adjustment',
        qtyChange: initialQty,
        unitCost: input.costPrice,
        note: 'Tồn kho ban đầu',
      });
    }
    return getProduct(meta.id)!;
  });
}

export function updateProduct(id: ID, raw: ProductInput): Product {
  const input = normalize(raw);
  return transaction(() => {
    const current = getProduct(id);
    if (!current) throw new Error('Không tìm thấy sản phẩm');
    if (current.trackingMode !== input.trackingMode && current.stockQty !== 0) {
      throw new Error('Chỉ đổi kiểu quản lý kho khi tồn kho bằng 0');
    }
    // Sản phẩm serial có sẵn vẫn sửa được khi hạ gói; chỉ chặn chuyển MỚI sang serial.
    if (input.trackingMode === 'serial' && current.trackingMode !== 'serial') {
      requireFeature('serialTracking', 'Quản lý serial/IMEI có ở gói Bán lẻ Nâng cao');
    }
    if (input.isService && !current.isService && current.stockQty !== 0) throw new Error('Chỉ chuyển thành dịch vụ khi tồn kho bằng 0');
    if (input.trackBatches && !current.trackBatches) requireFeature('batchExpiry', 'Quản lý lô / hạn dùng có ở gói Bán lẻ Nâng cao');
    assertUnique(input, id);
    getDb()
      .prepare(
        `UPDATE products SET sku = ?, barcode = ?, name = ?, category_id = ?, brand = ?, unit = ?,
          cost_price = ?, sale_price = ?, tracking_mode = ?, warranty_months = ?, min_stock_qty = ?,
          is_active = ?, specs = ?, track_batches = ?, is_service = ?, pinned = ?, expiry_warn_days = ?,
          updated_at = ?, version = version + 1, device_id = ?, dirty = 1
         WHERE id = ?`,
      )
      .run(
        input.sku, input.barcode, input.name, input.categoryId, input.brand, input.unit,
        input.costPrice, input.salePrice, input.trackingMode, input.warrantyMonths, input.minStockQty,
        input.isActive ? 1 : 0, JSON.stringify(input.specs ?? {}), input.trackBatches ? 1 : 0, input.isService ? 1 : 0, input.pinned ? 1 : 0,
        input.expiryWarnDays ?? null, nowIso(), getDeviceId(), id,
      );
    return getProduct(id)!;
  });
}

/** Xoá mềm để bản xoá cũng được đồng bộ sang máy khác. */
export function removeProduct(id: ID): void {
  const res = getDb()
    .prepare(
      `UPDATE products SET deleted_at = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .run(nowIso(), nowIso(), getDeviceId(), id);
  if (res.changes === 0) throw new Error('Không tìm thấy sản phẩm');
}
