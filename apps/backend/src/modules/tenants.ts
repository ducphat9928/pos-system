import { Router } from 'express';
import { z } from 'zod';
import { optionalPhone } from '../http/validate.js';
import { SHOP_SCALE_KEYS, SHOP_TYPE_KEYS, SHOP_TYPES, type ShopScale, type ShopType } from '@pos/shared-types';
import type { Db } from '../db/pool.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';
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
  phone: optionalPhone,
  email: z.email().nullish().or(z.literal('').transform(() => null)),
  address: optionalText,
  province: optionalText,
  note: optionalText,
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  assignedTechId: z.uuid().nullish(),
  /** Chế độ mạng: normal = lên mạng ít nhất 7 ngày/lần, market = 30 ngày (tiểu thương ở chợ, chỉ khi đã trả tiền). */
  offlineMode: z.enum(['normal', 'market']).optional(),
  /** Loại hình + quy mô (shop-types.ts): tạo shop không gửi gói → tự lấy gói gợi ý. */
  shopType: z.enum(SHOP_TYPE_KEYS as [ShopType, ...ShopType[]]).optional(),
  shopScale: z.enum(SHOP_SCALE_KEYS as [ShopScale, ...ShopScale[]]).optional(),
  /** Gói đã chọn: dùng thử theo gói này + mặc định khi đăng ký. null = bỏ chọn. */
  preferredPlanId: z.uuid().nullish(),
  /** Báo giá khởi đầu (gói + thiết bị) — giá chụp lúc báo khách. null = xoá báo giá. */
  hardwareQuote: z
    .object({
      cycle: z.enum(['monthly', 'semiannual', 'yearly']),
      items: z
        .array(
          z.object({
            modelId: z.uuid().nullable(),
            type: z.enum(['printer_k80', 'printer_label', 'scanner', 'cash_drawer', 'pos_pc', 'display', 'iot', 'other']),
            name: z.string().trim().min(1).max(200),
            qty: z.number().int().min(1).max(99),
            unitPrice: z.number().int().min(0).max(1_000_000_000),
          }),
        )
        .max(30),
    })
    .nullish(),
});

/** Gói gợi ý của loại hình + quy mô (theo mã gói) — null nếu gói đó chưa có trong DB. */
async function presetPlanId(db: Db, shopType: ShopType, scale: ShopScale): Promise<string | null> {
  const r = await db.query<{ id: string }>('SELECT id FROM plans WHERE code = $1', [SHOP_TYPES[shopType].plans[scale]]);
  return r.rows[0]?.id ?? null;
}

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  shopType: z.enum(SHOP_TYPE_KEYS as [ShopType, ...ShopType[]]).optional(),
  search: z.string().trim().max(100).optional(),
  /** 1 = shop đang trả phí (có gói, chưa huỷ/khoá hẳn) — ô MRR ở Tổng quan. */
  paying: z.literal('1').optional(),
  /** Chỉ shop tạo từ thời điểm này — ô “Shop mới tháng này”. */
  createdFrom: z.coerce.date().optional(),
  createdTo: z.coerce.date().optional(),
  /** Gói của đăng ký đang hiệu lực; none = chưa đăng ký gói — biểu đồ “Shop mới” ở Tổng quan. */
  planId: z.union([z.uuid(), z.literal('none')]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: offsetParam,
});

const SELECT = `
  SELECT t.id, t.code, t.name, t.owner_name AS "ownerName", t.phone, t.email, t.address, t.province, t.status,
         t.assigned_tech_id AS "assignedTechId", t.offline_mode AS "offlineMode", t.note,
         t.shop_type AS "shopType", t.shop_scale AS "shopScale", t.hardware_quote AS "hardwareQuote",
         t.preferred_plan_id AS "preferredPlanId", pp.code AS "preferredPlanCode", t.tags, t.created_at AS "createdAt", t.updated_at AS "updatedAt",
         s.id AS "subscriptionId", p.code AS "planCode", p.name AS "planName", s.billing_cycle AS "billingCycle",
         s.current_period_end AS "periodEnd",
         (SELECT COUNT(*)::int FROM pos_installations i WHERE i.tenant_id = t.id AND i.revoked_at IS NULL) AS "posCount"
  FROM tenants t
  LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled'
  LEFT JOIN plans p ON p.id = s.plan_id
  LEFT JOIN plans pp ON pp.id = t.preferred_plan_id`;

// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
tenantsRouter.use(requireAdmin('super_admin'));

tenantsRouter.get(
  '/',
  route(async (req, res) => {
    const q = listQuery.parse(req.query);
    const { rows, total } = await withAdmin(async (db) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.paying) where.push(`s.id IS NOT NULL AND t.status IN ('active', 'overdue_grace', 'soft_locked')`);
      if (q.createdFrom) where.push(`t.created_at >= $${params.push(q.createdFrom)}`);
      if (q.createdTo) where.push(`t.created_at < $${params.push(q.createdTo)}`);
      if (q.planId) where.push(q.planId === 'none' ? 's.id IS NULL' : `s.plan_id = $${params.push(q.planId)}`);
      if (q.status) {
        params.push(q.status);
        where.push(`t.status = $${params.length}`);
      }
      if (q.shopType) {
        params.push(q.shopType);
        where.push(`t.shop_type = $${params.length}`);
      }
      if (q.search) {
        params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where.push(`(t.name ILIKE $${params.length} OR t.code ILIKE $${params.length} OR t.phone ILIKE $${params.length})`);
      }
      const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled' ${cond}`,
          params,
        )
      ).rows[0]!.n;
      params.push(q.limit, q.offset);
      const r = await db.query(`${SELECT} ${cond} ORDER BY t.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
      return { rows: r.rows, total };
    });
    setTotal(res, total);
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
      const scale = t.shopScale ?? 'small';
      // Không gửi gói → lấy gói gợi ý của loại hình + quy mô (chỉ khi có gửi loại hình — không thì dùng thử gói mặc định
      // như cũ); gửi null = cố ý không chọn gói
      const planId = t.preferredPlanId !== undefined ? t.preferredPlanId : t.shopType ? await presetPlanId(db, t.shopType, scale) : null;
      const r = await db.query<{ id: string }>(
        `INSERT INTO tenants (code, name, owner_name, phone, email, address, province, note, tags, assigned_tech_id,
                              shop_type, shop_scale, preferred_plan_id, hardware_quote)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
        [
          t.code, t.name, t.ownerName, t.phone, t.email, t.address, t.province, t.note, t.tags, t.assignedTechId ?? null,
          t.shopType ?? 'other', scale, planId ?? null, t.hardwareQuote ?? null,
        ],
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
      shop_type: patch.shopType,
      shop_scale: patch.shopScale,
      preferred_plan_id: patch.preferredPlanId,
      hardware_quote: patch.hardwareQuote,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    const row = await withAdmin(async (db) => {
      if (entries.length) {
        const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(', ');
        const r = await db.query(`UPDATE tenants SET ${sets} WHERE id = $1`, [req.params['id'], ...entries.map(([, v]) => v)]);
        if (r.rowCount === 0) throw notFound('Không tìm thấy cửa hàng');
        await audit(db, req.admin!.sub, 'tenant.update', 'tenant', String(req.params['id']), Object.fromEntries(entries));
        // Đang dùng thử mà đổi gói đã chọn → dùng thử chuyển sang gói mới luôn (gói trả tiền thì phải tạo hoá đơn)
        let trialChanged = false;
        if (patch.preferredPlanId) {
          const u = await db.query(
            "UPDATE subscriptions SET plan_id = $2 WHERE tenant_id = $1 AND status = 'trial' AND plan_id <> $2",
            [req.params['id'], patch.preferredPlanId],
          );
          trialChanged = !!u.rowCount;
        }
        // Đổi chế độ mạng / trạng thái / loại hình / gói dùng thử → máy POS đang mở làm mới license ngay (realtime)
        if (patch.offlineMode !== undefined || patch.status !== undefined || patch.shopType !== undefined || trialChanged)
          await notifyTenant(db, String(req.params['id']), 'license');
      }
      return (await db.query(`${SELECT} WHERE t.id = $1`, [req.params['id']])).rows[0];
    });
    if (!row) throw notFound('Không tìm thấy cửa hàng');
    res.json(row);
  }),
);
