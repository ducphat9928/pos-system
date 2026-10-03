/**
 * Khách quét QR tại bàn để gọi món (bước I1+).
 *
 * Máy POS (license):
 * - POST /pos/qr-tables            { tableId, tableName, regenerate? } → mã QR của bàn (tạo / đổi tên / đổi mã mới)
 * - GET  /pos/qr-requests          yêu cầu gọi món đang chờ (status new)
 * - POST /pos/qr-requests/:id/accept | /reject   chỉ MỘT máy xử lý được mỗi yêu cầu (409 nếu máy khác đã xử lý)
 *
 * Công khai (điện thoại khách, không đăng nhập — web Next chuyển tiếp):
 * - GET  /public/order/:token                     tên quán, tên bàn, thực đơn (sản phẩm đang bán từ dữ liệu đồng bộ)
 * - GET  /public/order/:token/images/:name        ảnh món
 * - POST /public/order/:token                     gửi gọi món → báo máy POS qua WebSocket
 * - GET  /public/order/:token/requests/:publicId  trạng thái yêu cầu (chờ / đã nhận / từ chối)
 *
 * Giá luôn tính ở máy chủ theo dữ liệu của shop, không tin giá từ trình duyệt.
 * Chống spam: tối đa 5 yêu cầu chờ mỗi bàn / 10 phút, 100 / shop / 10 phút; yêu cầu chờ quá 2 giờ tự hết hạn.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { LicenseClaims } from '@pos/shared-types';
import { config } from '../config.js';
import { pool, withTenant, type Db } from '../db/pool.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { notifyTenant } from '../realtime/notify.js';
import { uploadsDir } from './device-photos.js';
import { authPos } from './pos.js';

export const posQrRouter = Router();
export const publicOrderRouter = Router();

const PER_TABLE_LIMIT = 5;
const PER_TENANT_LIMIT = 100;
const EXPIRE_HOURS = 2;
const IMAGE_NAME = /^[0-9a-f]{64}\.webp$/;

const newToken = () => randomBytes(16).toString('base64url');
const orderUrl = (token: string) => (config.PUBLIC_WEB_URL ? `${config.PUBLIC_WEB_URL}/order/${token}` : null);

async function posAuth(req: Request): Promise<LicenseClaims> {
  const header = req.headers.authorization ?? '';
  return authPos(header.startsWith('Bearer ') ? header.slice(7) : '', req.headers['x-device-id']);
}

/** Shop còn hoạt động + gói hiện tại (DB, không tin license cũ) có qrOrder. */
async function qrState(db: Db, tenantId: string): Promise<{ name: string; allowed: boolean }> {
  const r = await db.query<{ name: string; status: string; qr: boolean | null }>(
    `SELECT t.name, t.status, (p.features->>'qrOrder')::boolean AS qr
     FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled' LEFT JOIN plans p ON p.id = s.plan_id
     WHERE t.id = $1`,
    [tenantId],
  );
  const t = r.rows[0];
  if (!t) throw notFound('Không tìm thấy cửa hàng');
  return { name: t.name, allowed: t.qr === true && !['suspended', 'archived', 'cancelled'].includes(t.status) };
}

async function requireQr(db: Db, tenantId: string): Promise<void> {
  if (!(await qrState(db, tenantId)).allowed) throw new HttpError(403, 'Gói hiện tại không có gọi món QR tại bàn');
}

async function expireOld(db: Db, tenantId: string): Promise<void> {
  await db.query(
    `UPDATE qr_requests SET status = 'expired', handled_at = now()
     WHERE tenant_id = $1 AND status = 'new' AND created_at < now() - make_interval(hours => $2)`,
    [tenantId, EXPIRE_HOURS],
  );
}

// ---------- Máy POS ----------

posQrRouter.post(
  '/qr-tables',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const b = z
      .object({ tableId: z.string().min(1).max(64), tableName: z.string().trim().min(1).max(40), regenerate: z.boolean().optional() })
      .parse(req.body);
    const token = await withTenant(claims.tenant.id, async (db) => {
      await requireQr(db, claims.tenant.id);
      const r = await db.query<{ token: string }>(
        `INSERT INTO qr_tables (token, tenant_id, table_id, table_name) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, table_id) DO UPDATE SET table_name = excluded.table_name,
           token = CASE WHEN $5 THEN excluded.token ELSE qr_tables.token END
         RETURNING token`,
        [newToken(), claims.tenant.id, b.tableId, b.tableName, b.regenerate === true],
      );
      return r.rows[0]!.token;
    });
    res.json({ token, url: orderUrl(token) });
  }),
);

posQrRouter.get(
  '/qr-requests',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const out = await withTenant(claims.tenant.id, async (db) => {
      const state = await qrState(db, claims.tenant.id);
      if (!state.allowed) return { allowed: false, requests: [] };
      await expireOld(db, claims.tenant.id);
      const r = await db.query(
        `SELECT id, table_id AS "tableId", table_name AS "tableName", items, total, note, created_at AS "createdAt"
         FROM qr_requests WHERE tenant_id = $1 AND status = 'new' ORDER BY id LIMIT 50`,
        [claims.tenant.id],
      );
      return { allowed: true, requests: r.rows };
    });
    res.json(out);
  }),
);

/** Chuyển trạng thái yêu cầu đang chờ; máy khác đã xử lý → 409. */
async function handle(req: Request, status: 'accepted' | 'rejected', reason: string | null) {
  const claims = await posAuth(req);
  const id = z.coerce.number().int().positive().parse(req.params['id']);
  return withTenant(claims.tenant.id, async (db) => {
    const r = await db.query(
      `UPDATE qr_requests SET status = $3, reason = $4, handled_by = $5, handled_at = now()
       WHERE id = $1 AND tenant_id = $2 AND status = 'new'
       RETURNING id, table_id AS "tableId", table_name AS "tableName", items, total, note, created_at AS "createdAt"`,
      [id, claims.tenant.id, status, reason, claims.deviceId],
    );
    if (!r.rows[0]) throw new HttpError(409, 'Yêu cầu này đã được xử lý (máy khác đã nhận / từ chối, hoặc đã hết hạn)');
    return r.rows[0];
  });
}

posQrRouter.post(
  '/qr-requests/:id/accept',
  route(async (req, res) => {
    res.json(await handle(req, 'accepted', null));
  }),
);

posQrRouter.post(
  '/qr-requests/:id/reject',
  route(async (req, res) => {
    const reason = z.object({ reason: z.string().trim().max(200).optional() }).parse(req.body ?? {}).reason || null;
    res.json(await handle(req, 'rejected', reason));
  }),
);

// ---------- Công khai ----------

/** Tra mã QR → shop + bàn (bảng qr_tables không bật RLS). */
async function lookup(token: string): Promise<{ tenantId: string; tableId: string; tableName: string }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('Mã QR không hợp lệ');
  const r = await pool.query<{ tenant_id: string; table_id: string; table_name: string }>(
    'SELECT tenant_id, table_id, table_name FROM qr_tables WHERE token = $1',
    [token],
  );
  const t = r.rows[0];
  if (!t) throw notFound('Mã QR không hợp lệ hoặc đã được đổi — nhờ nhân viên quán kiểm tra');
  return { tenantId: t.tenant_id, tableId: t.table_id, tableName: t.table_name };
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  unit: string;
  categoryId: string | null;
  image: string | null;
}

/** Sản phẩm đang bán (không gồm hàng serial) từ dữ liệu đồng bộ của shop. */
async function menuItems(db: Db, tenantId: string, ids?: string[]): Promise<MenuItem[]> {
  const r = await db.query<{ id: string; data: Record<string, unknown> }>(
    `SELECT id, data FROM sync_records
     WHERE tenant_id = $1 AND entity = 'products' AND deleted_at IS NULL
       AND COALESCE(data->>'is_active', '1') = '1' AND COALESCE(data->>'tracking_mode', 'quantity') <> 'serial'
       AND ($2::text[] IS NULL OR id = ANY($2))`,
    [tenantId, ids ?? null],
  );
  return r.rows
    .map(({ id, data }) => ({
      id,
      name: String(data['name'] ?? ''),
      price: Number(data['sale_price'] ?? 0),
      unit: String(data['unit'] ?? ''),
      categoryId: typeof data['category_id'] === 'string' ? data['category_id'] : null,
      image: typeof data['image'] === 'string' && IMAGE_NAME.test(data['image']) ? data['image'] : null,
    }))
    .filter((p) => p.name && Number.isSafeInteger(p.price) && p.price >= 0);
}

publicOrderRouter.get(
  '/:token',
  route(async (req, res) => {
    const t = await lookup(String(req.params['token']));
    const out = await withTenant(t.tenantId, async (db) => {
      const state = await qrState(db, t.tenantId);
      if (!state.allowed) return { shop: { name: state.name }, table: { name: t.tableName }, open: false, categories: [], items: [] };
      const items = (await menuItems(db, t.tenantId)).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      const used = new Set(items.map((i) => i.categoryId));
      const cats = await db.query<{ id: string; data: Record<string, unknown> }>(
        "SELECT id, data FROM sync_records WHERE tenant_id = $1 AND entity = 'categories' AND deleted_at IS NULL",
        [t.tenantId],
      );
      const categories = cats.rows
        .filter((c) => used.has(c.id))
        .map((c) => ({ id: c.id, name: String(c.data['name'] ?? ''), sortOrder: Number(c.data['sort_order'] ?? 0) }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
        .map(({ id, name }) => ({ id, name }));
      return { shop: { name: state.name }, table: { name: t.tableName }, open: true, categories, items };
    });
    res.set('cache-control', 'no-store');
    res.json(out);
  }),
);

publicOrderRouter.get(
  '/:token/images/:name',
  route(async (req, res) => {
    const t = await lookup(String(req.params['token']));
    const name = String(req.params['name']);
    const path = join(uploadsDir(), 'products', t.tenantId, name);
    if (!IMAGE_NAME.test(name) || !existsSync(path)) throw notFound('Không có ảnh');
    res.set('cache-control', 'public, max-age=31536000, immutable');
    res.set('cross-origin-resource-policy', 'cross-origin');
    res.sendFile(path);
  }),
);

const orderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(64),
        qty: z.number().int().min(1, 'Số lượng không hợp lệ').max(50, 'Mỗi món tối đa 50'),
        note: z.string().trim().max(100, 'Ghi chú món tối đa 100 ký tự').optional(),
      }),
    )
    .min(1, 'Chưa chọn món nào')
    .max(30, 'Gọi tối đa 30 món một lần'),
  note: z.string().trim().max(200, 'Ghi chú tối đa 200 ký tự').optional(),
});

publicOrderRouter.post(
  '/:token',
  route(async (req, res) => {
    const t = await lookup(String(req.params['token']));
    const body = orderSchema.parse(req.body);
    const out = await withTenant(t.tenantId, async (db) => {
      if (!(await qrState(db, t.tenantId)).allowed) throw new HttpError(403, 'Quán đang tạm ngưng nhận gọi món qua QR — vui lòng gọi nhân viên');
      const recent = await db.query<{ table_n: number; tenant_n: number }>(
        `SELECT count(*) FILTER (WHERE table_id = $2)::int AS table_n, count(*)::int AS tenant_n FROM qr_requests
         WHERE tenant_id = $1 AND status = 'new' AND created_at > now() - interval '10 minutes'`,
        [t.tenantId, t.tableId],
      );
      if (recent.rows[0]!.table_n >= PER_TABLE_LIMIT) throw new HttpError(429, 'Bàn đã gửi nhiều yêu cầu đang chờ — vui lòng đợi nhân viên xác nhận');
      if (recent.rows[0]!.tenant_n >= PER_TENANT_LIMIT) throw new HttpError(429, 'Quán đang quá đông — vui lòng gọi nhân viên');

      const products = new Map((await menuItems(db, t.tenantId, body.items.map((i) => i.productId))).map((p) => [p.id, p]));
      const items = body.items.map((i) => {
        const p = products.get(i.productId);
        if (!p) throw new HttpError(409, 'Thực đơn vừa thay đổi — tải lại trang để xem món mới nhất');
        return { productId: p.id, name: p.name, qty: i.qty, unitPrice: p.price, note: i.note || null };
      });
      const total = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
      const publicId = randomBytes(12).toString('base64url');
      await db.query(
        `INSERT INTO qr_requests (public_id, tenant_id, table_id, table_name, items, total, note) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [publicId, t.tenantId, t.tableId, t.tableName, JSON.stringify(items), total, body.note || null],
      );
      await notifyTenant(db, t.tenantId, 'qr');
      return { id: publicId, status: 'new' as const, items, total };
    });
    res.status(201).json(out);
  }),
);

publicOrderRouter.get(
  '/:token/requests/:publicId',
  route(async (req, res) => {
    const t = await lookup(String(req.params['token']));
    const publicId = z.string().regex(/^[A-Za-z0-9_-]{10,40}$/).parse(req.params['publicId']);
    const out = await withTenant(t.tenantId, async (db) => {
      await expireOld(db, t.tenantId);
      const r = await db.query(
        `SELECT public_id AS id, status, reason, items, total, note, created_at AS "createdAt", handled_at AS "handledAt"
         FROM qr_requests WHERE tenant_id = $1 AND table_id = $2 AND public_id = $3`,
        [t.tenantId, t.tableId, publicId],
      );
      if (!r.rows[0]) throw notFound('Không tìm thấy yêu cầu gọi món');
      return r.rows[0];
    });
    res.set('cache-control', 'no-store');
    res.json(out);
  }),
);
