/**
 * Hồ sơ nhà cung cấp + báo cáo sự cố (migration 028).
 * - GET  /public/support                       hồ sơ nhà cung cấp (hotline, Zalo, email, địa chỉ, giờ hỗ trợ…) — landing page,
 *                                              trang lỗi, form lỗi, Cổng chủ shop, app bán hàng đều đọc từ đây
 * - GET/PUT /admin/provider-profile            Admin sửa hồ sơ (sửa một lần, mọi nơi cập nhật theo)
 * - POST /portal/incidents, GET /portal/incidents   chủ shop gửi / xem tiến độ sự cố của shop mình
 * - POST /pos/incidents                        app bán hàng gửi (license) — kèm thông tin kỹ thuật
 * - GET  /admin/incidents?status&search&tenantId, GET /admin/incidents/:id, PATCH /admin/incidents/:id
 */
import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { optionalPhone } from '../http/validate.js';
import { pool, withAdmin, withTenant, type Db } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';
import { requireOwner } from './portal.js';
import { authPos } from './pos.js';

export const publicSupportRouter = Router();
export const portalIncidentsRouter = Router();
export const posIncidentsRouter = Router();
export const adminIncidentsRouter = Router();

export const INCIDENT_STATUSES = ['new', 'in_progress', 'resolved', 'closed'] as const;
const CATEGORIES = ['printer', 'payment', 'sync', 'app', 'device', 'billing', 'other'] as const;

export interface ProviderProfile {
  name: string | null;
  phone: string | null;
  /** Link Zalo (số Zalo được đổi thành https://zalo.me/84…). */
  zalo: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  facebook: string | null;
  hours: string | null;
}

const zaloLink = (z: string | null) => (!z ? null : /^https?:\/\//.test(z) ? z : `https://zalo.me/${z.replace(/\D/g, '').replace(/^0/, '84')}`);

/** Đọc hồ sơ nhà cung cấp — đệm 30 giây (trang lỗi / app gọi nhiều), xoá đệm ngay khi Admin sửa. */
let cached: { at: number; data: ProviderProfile } | null = null;
export async function supportInfo(): Promise<ProviderProfile> {
  if (cached && Date.now() - cached.at < 30_000) return cached.data;
  const r = await pool.query<ProviderProfile & { zalo: string | null }>(
    'SELECT name, phone, zalo, email, address, website, facebook, hours FROM provider_profile WHERE id',
  );
  const p = r.rows[0];
  const data: ProviderProfile = p
    ? { ...p, zalo: zaloLink(p.zalo) }
    : { name: null, phone: null, zalo: null, email: null, address: null, website: null, facebook: null, hours: null };
  cached = { at: Date.now(), data };
  return data;
}

publicSupportRouter.get(
  '/support',
  route(async (_req, res) => {
    res.set('cache-control', 'public, max-age=30');
    res.json(await supportInfo());
  }),
);

adminIncidentsRouter.get(
  '/provider-profile',
  requireAdmin(),
  route(async (_req, res) => {
    const r = await withAdmin((db) =>
      db.query(
        `SELECT p.name, p.phone, p.zalo, p.email, p.address, p.website, p.facebook, p.hours, p.updated_at AS "updatedAt", a.name AS "updatedByName"
         FROM provider_profile p LEFT JOIN admin_users a ON a.id = p.updated_by WHERE p.id`,
      ),
    );
    res.json(r.rows[0] ?? {});
  }),
);

adminIncidentsRouter.put(
  '/provider-profile',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = z
      .object({
        name: text(150),
        phone: optionalPhone,
        zalo: text(200),
        email: z.email('Email không hợp lệ').nullish().or(z.literal('').transform(() => null)),
        address: text(300),
        website: text(200),
        facebook: text(200),
        hours: text(100),
      })
      .parse(req.body);
    await withAdmin((db) =>
      db.query(
        `UPDATE provider_profile SET name = $1, phone = $2, zalo = $3, email = $4, address = $5, website = $6, facebook = $7, hours = $8, updated_by = $9 WHERE id`,
        [b.name ?? null, b.phone ?? null, b.zalo ?? null, b.email ?? null, b.address ?? null, b.website ?? null, b.facebook ?? null, b.hours ?? null, req.admin!.sub],
      ),
    );
    cached = null;
    res.json(await supportInfo());
  }),
);

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullish();

const incidentInput = z.object({
  category: z.enum(CATEGORIES),
  severity: z.enum(['low', 'normal', 'urgent']).default('normal'),
  description: z.string().trim().min(5, 'Mô tả sự cố (ít nhất vài chữ)').max(4000),
  contactName: text(100),
  contactPhone: optionalPhone,
  /** Thông tin kỹ thuật app gửi kèm (phiên bản, máy, lỗi, log) — giới hạn ~16 KB. */
  context: z
    .record(z.string(), z.unknown())
    .default({})
    .refine((c) => JSON.stringify(c).length <= 16_000, 'Thông tin kỹ thuật quá dài'),
});

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Mã sự cố đọc qua điện thoại: SC + yyMMdd + 4 ký tự (giờ Việt Nam). */
function newCode(): string {
  const d = new Date(Date.now() + 7 * 3_600_000).toISOString();
  let r = '';
  for (let i = 0; i < 4; i++) r += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return `SC${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${r}`;
}

async function insertIncident(
  db: Db,
  tenantId: string,
  source: 'portal' | 'desktop' | 'mobile',
  b: z.infer<typeof incidentInput>,
  createdBy: string | null,
): Promise<{ id: string; code: string }> {
  for (let attempt = 0; ; attempt++) {
    const code = newCode();
    try {
      const r = await db.query<{ id: string }>(
        `INSERT INTO incidents (code, tenant_id, source, category, severity, description, contact_name, contact_phone, context, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [code, tenantId, source, b.category, b.severity, b.description, b.contactName ?? null, b.contactPhone ?? null, JSON.stringify(b.context), createdBy],
      );
      return { id: r.rows[0]!.id, code };
    } catch (e) {
      if ((e as { code?: string }).code !== '23505' || attempt >= 3) throw e; // trùng mã (hiếm) → sinh lại
    }
  }
}

/** Mỗi shop tối đa N sự cố / giờ — chặn app lỗi vòng lặp hay bấm gửi liên tục. */
async function assertNotFlooding(db: Db, tenantId: string) {
  const r = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM incidents WHERE tenant_id = $1 AND created_at > now() - interval '1 hour'", [tenantId]);
  if (r.rows[0]!.n >= 10) throw new HttpError(429, 'Shop đã gửi nhiều báo cáo trong 1 giờ — gọi hotline nếu cần gấp');
}

// ---------- Cổng chủ shop ----------

portalIncidentsRouter.use('/incidents', (req, res, next) => void requireOwner(req, res, next).catch(next));

const OWNER_SELECT = `SELECT i.id, i.code, i.source, i.category, i.severity, i.description, i.status, i.created_at AS "createdAt",
  i.updated_at AS "updatedAt", i.resolved_at AS "resolvedAt",
  (SELECT coalesce(json_agg(json_build_object('note', e.note, 'toStatus', e.to_status, 'createdAt', e.created_at) ORDER BY e.created_at DESC), '[]')
   FROM incident_events e WHERE e.incident_id = i.id AND e.public) AS replies
  FROM incidents i`;

portalIncidentsRouter.get(
  '/incidents',
  route(async (req, res) => {
    const t = req.owner!.tenantId;
    const rows = await withTenant(t, async (db) => (await db.query(`${OWNER_SELECT} WHERE i.tenant_id = $1 ORDER BY i.created_at DESC LIMIT 50`, [t])).rows);
    res.json({ rows, support: await supportInfo() });
  }),
);

portalIncidentsRouter.post(
  '/incidents',
  route(async (req, res) => {
    const b = incidentInput.parse(req.body);
    const t = req.owner!.tenantId;
    const out = await withTenant(t, async (db) => {
      await assertNotFlooding(db, t);
      return insertIncident(db, t, 'portal', b, req.owner!.sub);
    });
    res.status(201).json({ ...out, support: await supportInfo() });
  }),
);

// ---------- App bán hàng ----------

posIncidentsRouter.post(
  '/incidents',
  route(async (req, res) => {
    const header = req.headers.authorization ?? '';
    const c = await authPos(header.startsWith('Bearer ') ? header.slice(7) : '', req.headers['x-device-id']);
    const b = incidentInput.extend({ source: z.enum(['desktop', 'mobile']).default('desktop') }).parse(req.body);
    const out = await withTenant(c.tenant.id, async (db) => {
      await assertNotFlooding(db, c.tenant.id);
      const ctx = { ...b.context, terminalNo: c.terminalNo ?? null, deviceId: c.deviceId, plan: c.plan?.code ?? null };
      return insertIncident(db, c.tenant.id, b.source, { ...b, context: ctx }, null);
    });
    res.status(201).json({ ...out, support: await supportInfo() });
  }),
);

// ---------- Admin ----------

adminIncidentsRouter.use('/incidents', requireAdmin());

const ADMIN_SELECT = `SELECT i.id, i.code, i.tenant_id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode", i.source, i.category,
  i.severity, i.description, i.contact_name AS "contactName", coalesce(i.contact_phone, t.phone) AS "contactPhone", i.context,
  i.status, i.assigned_to AS "assignedTo", a.name AS "assignedName", i.admin_note AS "adminNote", i.resolved_at AS "resolvedAt",
  u.name AS "createdByName", i.created_at AS "createdAt", i.updated_at AS "updatedAt"
  FROM incidents i LEFT JOIN tenants t ON t.id = i.tenant_id LEFT JOIN admin_users a ON a.id = i.assigned_to
  LEFT JOIN tenant_users u ON u.id = i.created_by`;

adminIncidentsRouter.get(
  '/incidents',
  route(async (req, res) => {
    const q = z
      .object({
        status: z.enum(INCIDENT_STATUSES).optional(),
        tenantId: z.uuid().optional(),
        search: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
        offset: offsetParam,
      })
      .parse(req.query);
    const out = await withAdmin(async (db) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.status) where.push(`i.status = $${params.push(q.status)}`);
      if (q.tenantId) where.push(`i.tenant_id = $${params.push(q.tenantId)}`);
      if (q.search) {
        const n = params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where.push(`(i.code ILIKE $${n} OR i.description ILIKE $${n} OR t.name ILIKE $${n} OR t.code ILIKE $${n} OR i.contact_phone ILIKE $${n})`);
      }
      const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM incidents i LEFT JOIN tenants t ON t.id = i.tenant_id ${cond}`, params)).rows[0]!.n;
      params.push(q.limit, q.offset);
      // Khẩn cấp chưa xử lý lên đầu, rồi mới nhất
      const rows = (
        await db.query(
          `${ADMIN_SELECT} ${cond}
           ORDER BY (i.severity = 'urgent' AND i.status IN ('new', 'in_progress')) DESC, i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
          params,
        )
      ).rows;
      const counts = Object.fromEntries(
        (await db.query<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM incidents GROUP BY status')).rows.map((r) => [r.status, r.n]),
      );
      return { rows, counts, total };
    });
    setTotal(res, out.total);
    res.json({ rows: out.rows, counts: out.counts });
  }),
);

adminIncidentsRouter.get(
  '/incidents/:id',
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const out = await withAdmin(async (db) => {
      const inc = (await db.query(`${ADMIN_SELECT} WHERE i.id = $1`, [id])).rows[0];
      if (!inc) throw notFound('Không tìm thấy sự cố');
      const events = (
        await db.query(
          `SELECT e.id, e.from_status AS "fromStatus", e.to_status AS "toStatus", e.note, e.public, e.created_at AS "createdAt", a.name AS "actorName"
           FROM incident_events e LEFT JOIN admin_users a ON a.id = e.actor_id WHERE e.incident_id = $1 ORDER BY e.created_at DESC`,
          [id],
        )
      ).rows;
      const admins = (await db.query("SELECT id, name FROM admin_users WHERE is_active ORDER BY name")).rows;
      return { ...inc, events, admins };
    });
    res.json(out);
  }),
);

adminIncidentsRouter.patch(
  '/incidents/:id',
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const b = z
      .object({
        status: z.enum(INCIDENT_STATUSES).optional(),
        note: text(2000),
        /** Ghi chú gửi cho chủ shop xem ở Cổng chủ cửa hàng. */
        public: z.boolean().default(false),
        adminNote: text(4000),
        assignedTo: z.uuid().nullish(),
      })
      .parse(req.body);
    const sent = (k: string) => req.body && Object.prototype.hasOwnProperty.call(req.body, k);
    await withAdmin(async (db) => {
      const cur = (await db.query<{ status: string; tenant_id: string | null }>('SELECT status, tenant_id FROM incidents WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw notFound('Không tìm thấy sự cố');
      const cols: [string, unknown][] = [];
      const changed = !!b.status && b.status !== cur.status;
      if (changed) {
        cols.push(['status', b.status]);
        cols.push(['resolved_at', b.status === 'resolved' || b.status === 'closed' ? new Date() : null]);
      }
      if (sent('adminNote')) cols.push(['admin_note', b.adminNote ?? null]);
      if (sent('assignedTo')) cols.push(['assigned_to', b.assignedTo ?? null]);
      if (cols.length) await db.query(`UPDATE incidents SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map(([, v]) => v)]);
      if (changed || b.note)
        await db.query('INSERT INTO incident_events (incident_id, tenant_id, from_status, to_status, note, public, actor_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
          id,
          cur.tenant_id,
          changed ? cur.status : null,
          changed ? b.status : null,
          b.note ?? null,
          b.public,
          req.admin!.sub,
        ]);
    });
    res.json({ ok: true });
  }),
);
