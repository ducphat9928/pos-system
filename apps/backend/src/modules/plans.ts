import { Router } from 'express';
import { z } from 'zod';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { notFound, route } from '../http/errors.js';
import { audit } from './audit.js';

export const plansRouter = Router();

const money = z.number().int().min(0).max(1_000_000_000);

/** Giới hạn & tính năng theo gói — desktop bật/tắt theo các cờ này (ADMIN_PLAN mục 4.2). */
export const planLimits = z.object({
  maxPosDevices: z.number().int().min(1).max(100),
  maxStaff: z.number().int().min(0).max(1000), // thu ngân / nhân viên ngoài chủ shop — 0 = chỉ 1 tài khoản chủ shop
  maxProducts: z.number().int().min(1).nullable(), // null = không giới hạn
});

export const planFeatures = z.object({
  serialTracking: z.boolean(),
  batchExpiry: z.boolean(),
  cloudSync: z.boolean(),
  bankWebhook: z.boolean(),
  tts: z.boolean(),
  zaloOa: z.boolean(),
  tableMap: z.boolean(),
  kitchenPrint: z.boolean(),
  kds: z.boolean(),
  recipes: z.boolean(),
  commissions: z.boolean(),
  // Cờ mới: gói tạo trước khi có cờ này (hoặc form Admin cũ) coi như tắt
  qrOrder: z.boolean().default(false),
  payroll: z.boolean().default(false),
  timeBilling: z.boolean().default(false),
  reservations: z.boolean().default(false),
});

const planInput = z.object({
  code: z.string().trim().regex(/^[a-z0-9_]{2,32}$/, 'Mã gói gồm chữ thường, số, _'),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).nullish(),
  vertical: z.enum(['retail', 'fnb']),
  priceMonthly: money,
  priceSemiannual: money,
  priceYearly: money,
  limits: planLimits,
  features: planFeatures,
  isPublic: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

const SELECT = `SELECT id, code, name, description, vertical, price_monthly AS "priceMonthly",
  price_semiannual AS "priceSemiannual", price_yearly AS "priceYearly", limits, features,
  is_public AS "isPublic", sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt" FROM plans`;

// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
plansRouter.use(requireAdmin('super_admin'));

plansRouter.get(
  '/',
  route(async (_req, res) => {
    res.json(await withAdmin(async (db) => (await db.query(`${SELECT} ORDER BY vertical, sort_order, price_monthly`)).rows));
  }),
);

plansRouter.post(
  '/',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const p = planInput.parse(req.body);
    const row = await withAdmin(async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO plans (code, name, description, vertical, price_monthly, price_semiannual, price_yearly, limits, features, is_public, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [p.code, p.name, p.description ?? null, p.vertical, p.priceMonthly, p.priceSemiannual, p.priceYearly, p.limits, p.features, p.isPublic, p.sortOrder],
      );
      const id = r.rows[0]!.id;
      await audit(db, req.admin!.sub, 'plan.create', 'plan', id, p);
      return (await db.query(`${SELECT} WHERE id = $1`, [id])).rows[0];
    });
    res.status(201).json(row);
  }),
);

/**
 * Sửa gói: chỉ ảnh hưởng khách đăng ký MỚI — subscriptions đã chụp giá lúc ký (cột price).
 */
plansRouter.patch(
  '/:id',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const p = planInput.partial().parse(req.body);
    const cols: Record<string, unknown> = {
      code: p.code,
      name: p.name,
      description: p.description,
      vertical: p.vertical,
      price_monthly: p.priceMonthly,
      price_semiannual: p.priceSemiannual,
      price_yearly: p.priceYearly,
      limits: p.limits,
      features: p.features,
      is_public: req.body?.isPublic === undefined ? undefined : p.isPublic,
      sort_order: req.body?.sortOrder === undefined ? undefined : p.sortOrder,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    const row = await withAdmin(async (db) => {
      if (entries.length) {
        const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(', ');
        const r = await db.query(`UPDATE plans SET ${sets} WHERE id = $1`, [req.params['id'], ...entries.map(([, v]) => v)]);
        if (r.rowCount === 0) throw notFound('Không tìm thấy gói cước');
        await audit(db, req.admin!.sub, 'plan.update', 'plan', String(req.params['id']), Object.fromEntries(entries));
      }
      return (await db.query(`${SELECT} WHERE id = $1`, [req.params['id']])).rows[0];
    });
    if (!row) throw notFound('Không tìm thấy gói cước');
    res.json(row);
  }),
);
