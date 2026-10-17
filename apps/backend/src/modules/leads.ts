/**
 * Khách đăng ký từ trang giới thiệu (migration 027).
 * - POST /public/leads                  form "Dùng thử / Nhận báo giá" (không đăng nhập; chống spam theo IP + ô bẫy)
 * - GET  /admin/leads?status&search     danh sách (mới nhất trước) + số lượng theo trạng thái
 * - GET  /admin/leads/:id               chi tiết + lịch sử chăm sóc + các lần gửi khác cùng SĐT
 * - PATCH /admin/leads/:id { status?, note?, adminNote?, tenantId? }   đổi trạng thái / ghi chú (ghi lịch sử)
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { SHOP_TYPE_KEYS, type ShopType } from '@pos/shared-types';
import { pool, withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';

export const publicLeadsRouter = Router();
export const adminLeadsRouter = Router();

export const LEAD_STATUSES = ['new', 'contacted', 'waiting', 'won', 'lost'] as const;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullish();

/** SĐT Việt Nam: bỏ khoảng trắng / dấu chấm, +84 → 0, 10–11 số. */
const phone = z
  .string()
  .transform((s) => s.replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0'))
  .pipe(z.string().regex(/^0\d{9,10}$/, 'Số điện thoại chưa đúng (10–11 số)'));

const leadInput = z.object({
  name: z.string().trim().min(2, 'Nhập họ tên').max(100),
  phone,
  shopName: text(150),
  address: text(300),
  shopType: z.enum(SHOP_TYPE_KEYS as [ShopType, ...ShopType[]]).nullish(),
  need: z.enum(['trial', 'quote', 'consult']).default('trial'),
  message: text(1000),
  source: text(100),
  /** Ô bẫy: người thật không thấy, bot hay điền → bỏ qua âm thầm. */
  website: z.string().max(200).optional(),
});

/** Mỗi IP tối đa N lần gửi trong cửa sổ — chặn spam form. */
const hits = new Map<string, number[]>();
const MAX_PER_WINDOW = 5;
const WINDOW_MS = 10 * 60_000;

/** IP mạng nội bộ / cùng máy (server web gọi sang). */
const isInternal = (ip: string) => /^(::1|127\.|::ffff:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:(10|192\.168)\.)/.test(ip);

function clientIp(req: Request): string {
  const ip = req.ip ?? '';
  // Server web (Next server action) chuyển tiếp IP khách qua x-client-ip — chỉ tin khi request đến từ mạng nội bộ,
  // gọi thẳng từ ngoài thì header này bị bỏ qua (không giả IP để né giới hạn được)
  const fwd = req.headers['x-client-ip'];
  return (isInternal(ip) && typeof fwd === 'string' && fwd.trim() ? fwd.trim() : ip).slice(0, 64);
}

publicLeadsRouter.post(
  '/leads',
  route(async (req, res) => {
    const b = leadInput.parse(req.body);
    const ip = clientIp(req);
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_PER_WINDOW) throw new HttpError(429, 'Bạn đã gửi nhiều lần — vui lòng chờ ít phút hoặc nhắn Zalo cho chúng tôi');
    recent.push(now);
    hits.set(ip, recent);
    if (b.website) return void res.status(201).json({ ok: true }); // bot điền ô bẫy
    await pool.query(
      `INSERT INTO leads (name, phone, shop_name, address, shop_type, need, message, source, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [b.name, b.phone, b.shopName ?? null, b.address ?? null, b.shopType ?? null, b.need, b.message ?? null, b.source ?? null, ip || null, String(req.headers['user-agent'] ?? '').slice(0, 300) || null],
    );
    res.status(201).json({ ok: true });
  }),
);

// ---------- Admin ----------

adminLeadsRouter.use('/leads', requireAdmin());

const LEAD_SELECT = `SELECT l.id, l.name, l.phone, l.shop_name AS "shopName", l.address, l.shop_type AS "shopType", l.need, l.message,
  l.source, l.status, l.admin_note AS "adminNote", l.tenant_id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode",
  l.created_at AS "createdAt", l.updated_at AS "updatedAt",
  (SELECT count(*)::int FROM leads x WHERE x.phone = l.phone AND x.id <> l.id) AS "otherCount"
  FROM leads l LEFT JOIN tenants t ON t.id = l.tenant_id`;

adminLeadsRouter.get(
  '/leads',
  route(async (req, res) => {
    const q = z
      .object({
        status: z.enum(LEAD_STATUSES).optional(),
        search: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
        offset: offsetParam,
      })
      .parse(req.query);
    const out = await withAdmin(async (db) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.status) where.push(`l.status = $${params.push(q.status)}`);
      if (q.search) {
        const n = params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where.push(`(l.name ILIKE $${n} OR l.phone ILIKE $${n} OR l.shop_name ILIKE $${n} OR l.address ILIKE $${n})`);
      }
      const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM leads l ${cond}`, params)).rows[0]!.n;
      params.push(q.limit, q.offset);
      const rows = (await db.query(`${LEAD_SELECT} ${cond} ORDER BY l.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params)).rows;
      const counts = Object.fromEntries(
        (await db.query<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM leads GROUP BY status')).rows.map((r) => [r.status, r.n]),
      );
      return { rows, counts, total };
    });
    setTotal(res, out.total);
    res.json({ rows: out.rows, counts: out.counts });
  }),
);

adminLeadsRouter.get(
  '/leads/:id',
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const out = await withAdmin(async (db) => {
      const lead = (await db.query(`${LEAD_SELECT} WHERE l.id = $1`, [id])).rows[0] as { phone: string } | undefined;
      if (!lead) throw notFound('Không tìm thấy khách đăng ký');
      const events = (
        await db.query(
          `SELECT e.id, e.from_status AS "fromStatus", e.to_status AS "toStatus", e.note, e.created_at AS "createdAt", a.name AS "actorName"
           FROM lead_events e LEFT JOIN admin_users a ON a.id = e.actor_id WHERE e.lead_id = $1 ORDER BY e.created_at DESC`,
          [id],
        )
      ).rows;
      const others = (
        await db.query(
          `SELECT id, need, status, shop_name AS "shopName", created_at AS "createdAt" FROM leads WHERE phone = $1 AND id <> $2 ORDER BY created_at DESC LIMIT 20`,
          [lead.phone, id],
        )
      ).rows;
      return { ...lead, events, others };
    });
    res.json(out);
  }),
);

adminLeadsRouter.patch(
  '/leads/:id',
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const b = z
      .object({
        status: z.enum(LEAD_STATUSES).optional(),
        /** Ghi chú cho lần chăm sóc này (vào lịch sử). */
        note: text(1000),
        /** Ghi chú chung của khách (ghi đè). */
        adminNote: text(2000),
        tenantId: z.uuid().nullish(),
      })
      .parse(req.body);
    const sent = (k: string) => req.body && Object.prototype.hasOwnProperty.call(req.body, k);
    await withAdmin(async (db) => {
      const cur = (await db.query<{ status: string }>('SELECT status FROM leads WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw notFound('Không tìm thấy khách đăng ký');
      const cols: [string, unknown][] = [];
      if (b.status && b.status !== cur.status) cols.push(['status', b.status]);
      if (sent('adminNote')) cols.push(['admin_note', b.adminNote ?? null]);
      if (sent('tenantId')) {
        if (b.tenantId && !(await db.query('SELECT 1 FROM tenants WHERE id = $1', [b.tenantId])).rowCount) throw new HttpError(400, 'Không tìm thấy cửa hàng');
        cols.push(['tenant_id', b.tenantId ?? null]);
      }
      if (cols.length) await db.query(`UPDATE leads SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map(([, v]) => v)]);
      const changed = b.status && b.status !== cur.status;
      if (changed || b.note)
        await db.query('INSERT INTO lead_events (lead_id, from_status, to_status, note, actor_id) VALUES ($1, $2, $3, $4, $5)', [
          id,
          changed ? cur.status : null,
          changed ? b.status : null,
          b.note ?? null,
          req.admin!.sub,
        ]);
    });
    res.json({ ok: true });
  }),
);
