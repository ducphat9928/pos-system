/**
 * Đồng bộ dữ liệu máy POS ↔ cloud (bước H). Xác thực bằng license như /pos/*.
 * - POST /sync/push  { entity, rows[] }  → ghi đè theo (updated_at, version): bản mới hơn thắng
 * - GET  /sync/pull?after=<seq>&limit=   → bản ghi do MÁY KHÁC ghi, sau con trỏ
 *
 * Chặn (ADMIN_PLAN 5.2): shop từ `suspended` trở đi → push trả 402 (desktop giữ dirty, gia hạn xong đẩy bù);
 * `archived` / `cancelled` → cả pull cũng 402 (dữ liệu cloud đã chuyển sang lưu trữ lạnh).
 * Gói tắt `cloudSync` → 403.
 * - GET/PUT /sync/images/<sha256>.webp   ảnh sản phẩm (bước V): lưu theo mã băm nội dung — trùng không lưu lại,
 *   máy POS chỉ tải lên khi GET trả 404. File ở UPLOADS_DIR/products/<tenant_id>/, ≤ 200 KB, WebP.
 * - GET/PUT /sync/shop-settings          thông tin cửa hàng (tên, SĐT, địa chỉ, tài khoản ngân hàng, lời cảm ơn) dùng chung
 *   giữa các máy (bước M3b): bản có updated_at mới hơn thắng.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import express, { Router, type Request } from 'express';
import { z } from 'zod';
import { looseAccountNo, loosePhone } from '../http/validate.js';
import type { LicenseClaims } from '@pos/shared-types';
import { withTenant, type Db } from '../db/pool.js';
import { HttpError, route } from '../http/errors.js';
import { notifyTenant } from '../realtime/notify.js';
import { uploadsDir } from './device-photos.js';
import { authPos } from './pos.js';

export const syncRouter = Router();

export const SYNC_ENTITIES = [
  'categories',
  'products',
  'option_groups',
  'product_serials',
  'product_batches',
  'stock_movements',
  'staff',
  'customers',
  'vouchers',
  'time_rates',
  'dining_tables',
  'time_sessions',
  'reservations',
  'orders',
  'order_items',
  'payments',
  'loyalty_points',
  'order_returns',
  'order_return_items',
  'cash_entries',
] as const;

const MAX_ROWS = 500;
/**
 * Bản ghi mới ghi trong vài giây gần nhất chưa trả về khi kéo: seq cấp lúc INSERT nhưng transaction
 * có thể commit muộn hơn transaction có seq lớn hơn → máy đã qua con trỏ sẽ lỡ mất. Giao dịch push
 * chỉ là một câu INSERT nên 3 giây là dư.
 */
const PULL_SETTLE_SECONDS = Number(process.env['SYNC_SETTLE_SECONDS'] ?? 3);

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Thời gian không hợp lệ');
const rowSchema = z
  .object({
    id: z.string().min(1).max(64),
    created_at: iso,
    updated_at: iso,
    deleted_at: iso.nullable(),
    version: z.number().int().min(1),
    device_id: z.string().min(1).max(64),
  })
  .passthrough();

const pushSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  rows: z.array(rowSchema).min(1).max(MAX_ROWS),
});

async function syncAuth(req: Request): Promise<LicenseClaims> {
  const header = req.headers.authorization ?? '';
  return authPos(header.startsWith('Bearer ') ? header.slice(7) : '', req.headers['x-device-id']);
}

/** Trạng thái shop & gói lấy từ DB (không tin license — có thể cũ). */
async function assertSyncAllowed(db: Db, tenantId: string, kind: 'push' | 'pull'): Promise<void> {
  const r = await db.query<{ status: string; cloud_sync: boolean | null }>(
    `SELECT t.status, (p.features->>'cloudSync')::boolean AS cloud_sync
     FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled' LEFT JOIN plans p ON p.id = s.plan_id
     WHERE t.id = $1`,
    [tenantId],
  );
  const t = r.rows[0];
  if (!t) throw new HttpError(404, 'Không tìm thấy cửa hàng');
  if (['archived', 'cancelled'].includes(t.status)) throw new HttpError(402, 'Dữ liệu cloud của cửa hàng đang lưu trữ — gia hạn để khôi phục');
  if (kind === 'push' && t.status === 'suspended') throw new HttpError(402, 'Gói cước đã hết hạn — dừng đồng bộ, gia hạn để đồng bộ bù');
  if (t.cloud_sync !== true) throw new HttpError(403, 'Gói hiện tại không có đồng bộ cloud');
}

syncRouter.post(
  '/push',
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const b = pushSchema.parse(req.body);
    const ids = new Set(b.rows.map((r) => r.id));
    if (ids.size !== b.rows.length) throw new HttpError(400, 'Trùng id trong cùng một lần đẩy');
    const accepted = await withTenant(claims.tenant.id, async (db) => {
      await assertSyncAllowed(db, claims.tenant.id, 'push');
      const r = await db.query(
        `INSERT INTO sync_records (tenant_id, entity, id, data, updated_at, version, deleted_at, device_id)
         SELECT $1, $2, r->>'id', r - 'dirty', (r->>'updated_at')::timestamptz, (r->>'version')::int,
                NULLIF(r->>'deleted_at', '')::timestamptz, r->>'device_id'
         FROM jsonb_array_elements($3::jsonb) r
         ON CONFLICT (tenant_id, entity, id) DO UPDATE SET
           data = excluded.data, updated_at = excluded.updated_at, version = excluded.version,
           deleted_at = excluded.deleted_at, device_id = excluded.device_id, seq = nextval('sync_seq'), received_at = now()
         WHERE (excluded.updated_at, excluded.version) > (sync_records.updated_at, sync_records.version)`,
        [claims.tenant.id, b.entity, JSON.stringify(b.rows)],
      );
      // Máy khác của shop kéo về ngay (máy vừa đẩy tự bỏ qua bản của mình khi kéo).
      if (r.rowCount) await notifyTenant(db, claims.tenant.id, 'sync');
      return r.rowCount ?? 0;
    });
    // Bản cũ hơn bản trên cloud bị bỏ qua (máy khác đã sửa sau) — vẫn coi như đã đẩy xong.
    res.json({ received: b.rows.length, accepted });
  }),
);

const pullQuery = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_ROWS).default(MAX_ROWS),
});

syncRouter.get(
  '/pull',
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const q = pullQuery.parse(req.query);
    const out = await withTenant(claims.tenant.id, async (db) => {
      await assertSyncAllowed(db, claims.tenant.id, 'pull');
      const r = await db.query<{ entity: string; data: Record<string, unknown>; seq: number }>(
        `SELECT entity, data, seq FROM sync_records
         WHERE tenant_id = $1 AND seq > $2 AND device_id <> $3 AND received_at < now() - make_interval(secs => $5)
         ORDER BY seq LIMIT $4`,
        [claims.tenant.id, q.after, claims.deviceId, q.limit, PULL_SETTLE_SECONDS],
      );
      // Con trỏ tiến tới seq lớn nhất đã "lắng" (kể cả bản của chính máy này) để lần sau không quét lại.
      const top = await db.query<{ seq: number | null }>(
        `SELECT max(seq) AS seq FROM sync_records WHERE tenant_id = $1 AND seq > $2 AND received_at < now() - make_interval(secs => $3)`,
        [claims.tenant.id, q.after, PULL_SETTLE_SECONDS],
      );
      const hasMore = r.rows.length === q.limit;
      const cursor = hasMore ? r.rows.at(-1)!.seq : (top.rows[0]?.seq ?? q.after);
      return { rows: r.rows.map((x) => ({ entity: x.entity, data: x.data })), cursor, hasMore };
    });
    res.json(out);
  }),
);

// ---------- Ảnh sản phẩm (bước V) ----------

const IMAGE_NAME = /^[0-9a-f]{64}\.webp$/;
const MAX_IMAGE_BYTES = 200 * 1024;
const imagePath = (tenantId: string, name: string) => join(uploadsDir(), 'products', tenantId, name);

syncRouter.get(
  '/images/:name',
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const name = String(req.params['name']);
    const path = imagePath(claims.tenant.id, name);
    if (!IMAGE_NAME.test(name) || !existsSync(path)) throw new HttpError(404, 'Chưa có ảnh');
    // Tên = mã băm nội dung → không bao giờ đổi, cache lâu dài
    res.set('cache-control', 'private, max-age=31536000, immutable');
    res.sendFile(path);
  }),
);

syncRouter.put(
  '/images/:name',
  express.raw({ type: 'image/webp', limit: MAX_IMAGE_BYTES }),
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const name = String(req.params['name']);
    if (!IMAGE_NAME.test(name)) throw new HttpError(400, 'Tên ảnh không hợp lệ');
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body) || body.length < 12 || body.toString('ascii', 0, 4) !== 'RIFF' || body.toString('ascii', 8, 12) !== 'WEBP') {
      throw new HttpError(400, 'Ảnh phải là WebP (≤ 200 KB)');
    }
    if (`${createHash('sha256').update(body).digest('hex')}.webp` !== name) throw new HttpError(400, 'Mã băm không khớp nội dung ảnh');
    await withTenant(claims.tenant.id, (db) => assertSyncAllowed(db, claims.tenant.id, 'push'));
    const path = imagePath(claims.tenant.id, name);
    if (!existsSync(path)) {
      await mkdir(join(uploadsDir(), 'products', claims.tenant.id), { recursive: true });
      await writeFile(path, body);
    }
    res.status(201).json({ ok: true });
  }),
);

// ---------- Thông tin cửa hàng dùng chung (bước M3b) ----------

const shopSettingsSchema = z.object({
  data: z.object({
    shopName: z.string().max(200),
    phone: loosePhone(40),
    address: z.string().max(300),
    bankBin: z.string().max(10),
    bankAccountNo: looseAccountNo(30),
    bankAccountName: z.string().max(60),
    receiptFooter: z.string().max(300),
    // Máy POS bản cũ không gửi wifi → mặc định trống
    wifiName: z.string().max(100).default(''),
    wifiPassword: z.string().max(100).default(''),
    // Máy POS bản cũ không gửi → bỏ trống, máy POS tự lấy mặc định
    expiryWarnDays: z.number().int().min(1).max(365).optional(),
    // Ghi chú nhanh khi chọn món — máy POS bản cũ không gửi
    quickNotes: z.array(z.string().max(60)).max(50).optional(),
    // Mục thanh bên chủ shop ẩn — máy POS bản cũ không gửi
    hiddenNav: z.array(z.string().max(30)).max(30).optional(),
    // Tích điểm / hạng thẻ: máy POS tự kiểm (shared/loyalty.ts cleanLoyalty), máy chủ chỉ giữ nguyên để chia cho các máy
    loyalty: z.looseObject({}).optional(),
  }),
  updatedAt: z.iso.datetime(),
});

syncRouter.get(
  '/shop-settings',
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const row = await withTenant(claims.tenant.id, async (db) => {
      await assertSyncAllowed(db, claims.tenant.id, 'pull');
      const r = await db.query<{ data: unknown; updated_at: Date }>('SELECT data, updated_at FROM tenant_shop_settings WHERE tenant_id = $1', [claims.tenant.id]);
      return r.rows[0];
    });
    res.json(row ? { data: row.data, updatedAt: row.updated_at.toISOString() } : { data: null, updatedAt: null });
  }),
);

syncRouter.put(
  '/shop-settings',
  route(async (req, res) => {
    const claims = await syncAuth(req);
    const b = shopSettingsSchema.parse(req.body);
    const accepted = await withTenant(claims.tenant.id, async (db) => {
      await assertSyncAllowed(db, claims.tenant.id, 'push');
      const r = await db.query(
        `INSERT INTO tenant_shop_settings (tenant_id, data, updated_at, device_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, device_id = excluded.device_id
         WHERE excluded.updated_at > tenant_shop_settings.updated_at`,
        [claims.tenant.id, JSON.stringify(b.data), b.updatedAt, claims.deviceId],
      );
      if (r.rowCount) await notifyTenant(db, claims.tenant.id, 'sync');
      return (r.rowCount ?? 0) > 0;
    });
    res.json({ accepted });
  }),
);
