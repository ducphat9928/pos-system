import { Router } from 'express';
import { z } from 'zod';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { notFound, route } from '../http/errors.js';
import { notifyTenant } from '../realtime/notify.js';
import { audit } from './audit.js';

export const tenantsRouter = Router();

const STATUSES = ['lead', 'trial', 'active', 'overdue_grace', 'soft_locked', 'suspended', 'archived', 'cancelled'] as const;

const optionalText = z
  .string()
  .trim()
  .max(500)
  .transform((s) => s || null)
  .nullish();

const tenantInput = z.object({
  // Mã ngắn in trên nội dung chuyển khoản / mã kích hoạt: IN HOA, không dấu.
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,16}$/, 'Mã shop gồm 3–16 chữ IN HOA hoặc số, không dấu'),
  name: z.string().trim().min(1, 'Tên cửa hàng không được trống').max(200),
  ownerName: optionalText,
  phone: optionalText,
  email: z.email().nullish().or(z.literal('').transform(() => null)),
  address: optionalText,
  province: optionalText,
  note: optionalText,
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  assignedTechId: z.uuid().nullish(),
  /** Chế độ mạng: normal = lên mạng ít nhất 7 ngày/lần, market = 30 ngày (tiểu thương ở chợ, chỉ khi đã trả tiền). */
  offlineMode: z.enum(['normal', 'market']).optional(),
});

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const SELECT = `
  SELECT t.id, t.code, t.name, t.owner_name AS "ownerName", t.phone, t.email, t.address, t.province, t.status,
         t.assigned_tech_id AS "assignedTechId", t.offline_mode AS "offlineMode", t.note, t.tags, t.created_at AS "createdAt", t.updated_at AS "updatedAt",
         s.id AS "subscriptionId", p.code AS "planCode", p.name AS "planName", s.billing_cycle AS "billingCycle",
         s.current_period_end AS "periodEnd",
         (SELECT COUNT(*)::int FROM pos_installations i WHERE i.tenant_id = t.id AND i.revoked_at IS NULL) AS "posCount"
  FROM tenants t
  LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled'
  LEFT JOIN plans p ON p.id = s.plan_id`;

// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
tenantsRouter.use(requireAdmin('super_admin'));

tenantsRouter.get(
  '/',
  route(async (req, res) => {
    const q = listQuery.parse(req.query);
    const rows = await withAdmin(async (db) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.status) {
        params.push(q.status);
        where.push(`t.status = $${params.length}`);
      }
      if (q.search) {
        params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where.push(`(t.name ILIKE $${params.length} OR t.code ILIKE $${params.length} OR t.phone ILIKE $${params.length})`);
      }
      params.push(q.limit, q.offset);
      const r = await db.query(
        `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return r.rows;
    });
    res.json(rows);
  }),
);

tenantsRouter.get(
  '/:id',
  route(async (req, res) => {
    const row = await withAdmin(async (db) => (await db.query(`${SELECT} WHERE t.id = $1`, [req.params['id']])).rows[0]);
    if (!row) throw notFound('Không tìm thấy cửa hàng');
    res.json(row);
  }),
);

tenantsRouter.post(
  '/',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const t = tenantInput.parse(req.body);
    const row = await withAdmin(async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO tenants (code, name, owner_name, phone, email, address, province, note, tags, assigned_tech_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [t.code, t.name, t.ownerName, t.phone, t.email, t.address, t.province, t.note, t.tags, t.assignedTechId ?? null],
      );
      const id = r.rows[0]!.id;
      await audit(db, req.admin!.sub, 'tenant.create', 'tenant', id, { code: t.code, name: t.name });
      return (await db.query(`${SELECT} WHERE t.id = $1`, [id])).rows[0];
    });
    res.status(201).json(row);
  }),
);

tenantsRouter.patch(
  '/:id',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const patch = tenantInput.partial().extend({ status: z.enum(STATUSES).optional() }).parse(req.body);
    const cols: Record<string, unknown> = {
      code: patch.code,
      name: patch.name,
      owner_name: patch.ownerName,
      phone: patch.phone,
      email: patch.email,
      address: patch.address,
      province: patch.province,
      note: patch.note,
      tags: req.body?.tags === undefined ? undefined : patch.tags,
      assigned_tech_id: patch.assignedTechId,
      offline_mode: patch.offlineMode,
      status: patch.status,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    const row = await withAdmin(async (db) => {
      if (entries.length) {
        const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(', ');
        const r = await db.query(`UPDATE tenants SET ${sets} WHERE id = $1`, [req.params['id'], ...entries.map(([, v]) => v)]);
        if (r.rowCount === 0) throw notFound('Không tìm thấy cửa hàng');
        await audit(db, req.admin!.sub, 'tenant.update', 'tenant', String(req.params['id']), Object.fromEntries(entries));
        // Đổi chế độ mạng / trạng thái → máy POS đang mở làm mới license ngay (realtime)
        if (patch.offlineMode !== undefined || patch.status !== undefined) await notifyTenant(db, String(req.params['id']), 'license');
      }
      return (await db.query(`${SELECT} WHERE t.id = $1`, [req.params['id']])).rows[0];
    });
    if (!row) throw notFound('Không tìm thấy cửa hàng');
    res.json(row);
  }),
);
