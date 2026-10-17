/**
 * Lô / hạn dùng (bước J, gói có tính năng batchExpiry).
 * - Số lượng còn của một lô = tổng stock_movements.qty_change có batch_id đó (đồng bộ nhiều máy vẫn đúng).
 * - Bán: trừ lô hết hạn sớm nhất trước (FEFO), bỏ qua lô đã hết hạn; hàng tồn từ trước khi bật quản lý lô
 *   (phiếu kho không có batch_id) được trừ sau cùng.
 */
import type { ID, ProductBatch } from '@pos/shared-types';
import type { BatchStock, ExpiringBatch } from '@shared/ipc';
import { getDb, newSyncMeta, SYNC_SELECT, syncMetaFromRow, type SyncRow } from '../db/database';
import { getSettings } from './settings';

/** Số ngày trước hạn dùng thì cảnh báo — mặc định của shop (Cài đặt), sản phẩm có thể đặt riêng. */
export const EXPIRY_WARN_DAYS = 30;

interface BatchRow extends SyncRow {
  product_id: string;
  batch_no: string | null;
  expiry_date: string;
  cost_price: number;
  received_at: string;
}

function fromRow(r: BatchRow): ProductBatch {
  return {
    ...syncMetaFromRow(r),
    productId: r.product_id,
    batchNo: r.batch_no,
    expiryDate: r.expiry_date,
    costPrice: r.cost_price,
    receivedAt: r.received_at,
  };
}

/** Ngày hôm nay theo giờ máy, dạng YYYY-MM-DD (hạn dùng so theo ngày). */
export function today(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeExpiry(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new Error('Nhập hạn dùng (ngày/tháng/năm)');
  return v;
}

/** Lô cùng sản phẩm + số lô + hạn dùng thì dùng lại; không có thì tạo. Gọi trong transaction(). */
export function findOrCreateBatch(productId: ID, batchNo: string | null, expiryDate: string, costPrice: number): ID {
  const db = getDb();
  const found = db
    .prepare('SELECT id FROM product_batches WHERE product_id = ? AND batch_no IS ? AND expiry_date = ? AND deleted_at IS NULL')
    .get(productId, batchNo, expiryDate) as { id: string } | undefined;
  if (found) return found.id;
  const meta = newSyncMeta();
  db.prepare(
    `INSERT INTO product_batches (id, created_at, updated_at, deleted_at, version, device_id, product_id, batch_no, expiry_date, cost_price, received_at)
     VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?)`,
  ).run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, productId, batchNo, expiryDate, costPrice, meta.createdAt);
  return meta.id;
}

const REMAINING = `COALESCE((SELECT SUM(m.qty_change) FROM stock_movements m WHERE m.batch_id = b.id AND m.deleted_at IS NULL), 0)`;

/** Các lô còn hàng của sản phẩm, hết hạn sớm nhất trước. */
export function listBatches(productId: ID, includeEmpty = false): BatchStock[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT.split(', ').map((c) => `b.${c}`).join(', ')}, b.product_id, b.batch_no, b.expiry_date, b.cost_price, b.received_at,
              ${REMAINING} AS remaining
       FROM product_batches b WHERE b.product_id = ? AND b.deleted_at IS NULL
       ${includeEmpty ? '' : `AND ${REMAINING} > 0`}
       ORDER BY b.expiry_date, b.received_at`,
    )
    .all(productId) as unknown as (BatchRow & { remaining: number })[];
  const t = today();
  return rows.map((r) => ({ ...fromRow(r), remaining: r.remaining, expired: r.expiry_date < t }));
}

/** Số ngày cảnh báo mặc định của shop. */
export function defaultWarnDays(): number {
  return getSettings().expiryWarnDays || EXPIRY_WARN_DAYS;
}

/**
 * Lô còn hàng đã hết hạn hoặc sắp hết hạn (mọi sản phẩm).
 * `days` bỏ trống = mỗi sản phẩm theo số ngày cảnh báo riêng, không đặt thì theo mặc định của shop.
 */
export function listExpiringBatches(days?: number): ExpiringBatch[] {
  const fallback = days ?? defaultWarnDays();
  const t = today();
  const rows = getDb()
    .prepare(
      `SELECT b.id, b.product_id, p.name AS product_name, p.sku, p.unit, b.batch_no, b.expiry_date, ${REMAINING} AS remaining,
              ${days === undefined ? 'COALESCE(p.expiry_warn_days, ?)' : '?'} AS warn_days
       FROM product_batches b JOIN products p ON p.id = b.product_id
       WHERE b.deleted_at IS NULL AND p.deleted_at IS NULL AND ${REMAINING} > 0
         AND julianday(b.expiry_date) - julianday(?) <= ${days === undefined ? 'COALESCE(p.expiry_warn_days, ?)' : '?'}
       ORDER BY b.expiry_date, p.name`,
    )
    .all(fallback, t, fallback) as {
    id: string;
    product_id: string;
    product_name: string;
    sku: string;
    unit: string;
    batch_no: string | null;
    expiry_date: string;
    remaining: number;
    warn_days: number;
  }[];
  return rows.map((r) => ({
    batchId: r.id,
    productId: r.product_id,
    productName: r.product_name,
    sku: r.sku,
    unit: r.unit,
    batchNo: r.batch_no,
    expiryDate: r.expiry_date,
    remaining: r.remaining,
    expired: r.expiry_date < t,
    warnDays: r.warn_days,
  }));
}

/**
 * Chia số lượng bán theo FEFO. Trả về [{batchId, qty, unitCost}] — batchId null = hàng tồn không có lô.
 * Báo lỗi nếu phần còn hạn không đủ (hàng hết hạn không được bán).
 */
export function allocateFefo(productId: ID, qty: number, productName: string, unit: string, fallbackCost: number): { batchId: ID | null; qty: number; unitCost: number }[] {
  const batches = listBatches(productId);
  const out: { batchId: ID | null; qty: number; unitCost: number }[] = [];
  let left = qty;
  for (const b of batches) {
    if (left === 0) break;
    if (b.expired) continue;
    const take = Math.min(left, b.remaining);
    out.push({ batchId: b.id, qty: take, unitCost: b.costPrice });
    left -= take;
  }
  if (left > 0) {
    // Hàng nhập trước khi bật quản lý lô (phiếu kho không gắn lô)
    const loose = (
      getDb().prepare('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_movements WHERE product_id = ? AND batch_id IS NULL AND deleted_at IS NULL').get(productId) as { n: number }
    ).n;
    const take = Math.min(left, Math.max(0, loose));
    if (take > 0) {
      out.push({ batchId: null, qty: take, unitCost: fallbackCost });
      left -= take;
    }
  }
  if (left > 0) {
    const expired = batches.filter((b) => b.expired).reduce((s, b) => s + b.remaining, 0);
    throw new Error(
      expired > 0
        ? `"${productName}" chỉ còn ${qty - left} ${unit} còn hạn dùng (${expired} ${unit} đã hết hạn — không được bán)`
        : `"${productName}" chỉ còn ${qty - left} ${unit} trong kho`,
    );
  }
  return out;
}
