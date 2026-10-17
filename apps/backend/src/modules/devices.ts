/**
 * Admin: kho thiết bị phần cứng & bảo hành (ADMIN_PLAN mục 4.3, 5.5, 11.3 — chỉ bán đứt).
 * - GET /admin/device-models?search&group&type&active&stock, POST /admin/device-models, PATCH /admin/device-models/:id
 *   (mặt hàng: máy theo serial hoặc vật tư theo số lượng — ảnh, nhập / bán vật tư: modules/supplies.ts)
 * - GET /admin/devices?status&tenantId&modelId&search, GET /admin/devices/alerts, GET /admin/devices/:id
 * - POST /admin/devices/bulk                nhập kho nhiều serial, hoặc theo số lượng (tự cấp mã tạm KSN-…)
 * - PATCH /admin/devices/:id/serial         đổi mã tạm / serial nhập sai sang serial thật
 * - POST /admin/devices/sell                bán máy cho shop (+ hoá đơn device_sale)
 * - POST /admin/devices/:id/warranty-in     nhận máy bảo hành (có thể cho mượn máy khác)
 * - POST /admin/devices/:id/warranty-out    trả máy (thu hồi máy mượn, phí sửa → hoá đơn service)
 * - POST /admin/devices/:id/dispose         máy trong kho: trả nhà phân phối / thanh lý
 * - POST /admin/devices/:id/notes
 * Ảnh thiết bị: modules/device-photos.ts
 */
import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { TEMP_SERIAL_PREFIX } from '@pos/shared-types';
import { createInvoice } from '../billing/service.js';
import { withAdmin, type Db } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';
import { audit } from './audit.js';

export const devicesRouter = Router();
devicesRouter.use(requireAdmin());

export const DEVICE_TYPES = [
  'printer_k80', 'printer_label', 'scanner', 'cash_drawer', 'pos_pc', 'display', 'iot', 'other',
  'paper', 'label_paper', 'accessory',
] as const;
/** Loại mặc định là vật tư tiêu hao (bán theo số lượng) — dùng khi tạo mặt hàng không gửi tracking. */
const SUPPLY_TYPES: readonly string[] = ['paper', 'label_paper', 'accessory'];
const STATUSES = ['in_stock', 'installed', 'repairing', 'returned', 'retired'] as const;
/** Cảnh báo: máy sửa quá số ngày này, bảo hành hết trong số ngày này. */
const REPAIR_ALERT_DAYS = 7;
const WARRANTY_ALERT_DAYS = 30;

const money = z.number().int().min(0).max(1_000_000_000);
const note = z
  .string()
  .trim()
  .max(1000)
  .transform((s) => s || null)
  .nullish();
const uuid = (raw: unknown) => z.uuid('Mã không hợp lệ').parse(raw);

const modelInput = z.object({
  type: z.enum(DEVICE_TYPES),
  brand: z.string().trim().min(1, 'Nhập hãng').max(60),
  model: z.string().trim().min(1, 'Nhập tên mẫu').max(120),
  costPrice: money.default(0),
  salePrice: money.default(0),
  warrantyMonths: z.number().int().min(0).max(120).default(12),
  isActive: z.boolean().default(true),
  /** serial: máy có serial (kho = bảng devices); quantity: vật tư theo số lượng (kho = stock_qty). */
  tracking: z.enum(['serial', 'quantity']).optional(),
  unit: z.string().trim().min(1).max(20).default('cái'),
  description: z
    .string()
    .trim()
    .max(1000)
    .transform((s) => s || null)
    .nullish(),
});

export const MODEL_SELECT = `SELECT id, type, brand, model, cost_price AS "costPrice", sale_price AS "salePrice", warranty_months AS "warrantyMonths",
  is_active AS "isActive", tracking, unit, image, description,
  CASE WHEN tracking = 'quantity' THEN stock_qty
       ELSE (SELECT COUNT(*)::int FROM devices d WHERE d.model_id = m.id AND d.status = 'in_stock') END AS "inStock"
  FROM device_models m`;

const modelQuery = z.object({
  search: z.string().trim().max(100).optional(),
  /** device = máy theo serial, supply = vật tư theo số lượng */
  group: z.enum(['device', 'supply']).optional(),
  type: z.enum(DEVICE_TYPES).optional(),
  active: z.enum(['1', '0']).optional(),
  stock: z.enum(['in', 'out']).optional(),
});

devicesRouter.get(
  '/device-models',
  route(async (req, res) => {
    const q = modelQuery.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (q.search) add('(m.brand ILIKE ? OR m.model ILIKE ? OR m.description ILIKE ?)', `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    if (q.group) add('m.tracking = ?', q.group === 'supply' ? 'quantity' : 'serial');
    if (q.type) add('m.type = ?', q.type);
    if (q.active) add('m.is_active = ?', q.active === '1');
    const sql = `SELECT * FROM (${MODEL_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}) x
      ${q.stock ? `WHERE "inStock" ${q.stock === 'in' ? '> 0' : '= 0'}` : ''}
      ORDER BY "isActive" DESC, tracking, type, brand, model`;
    res.json(await withAdmin(async (db) => (await db.query(sql, params)).rows));
  }),
);

devicesRouter.post(
  '/device-models',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = modelInput.parse(req.body);
    const row = await withAdmin(async (db) => {
      const tracking = b.tracking ?? (SUPPLY_TYPES.includes(b.type) ? 'quantity' : 'serial');
      const r = await db.query<{ id: string }>(
        `INSERT INTO device_models (type, brand, model, cost_price, sale_price, warranty_months, is_active, tracking, unit, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [b.type, b.brand, b.model, b.costPrice, b.salePrice, b.warrantyMonths, b.isActive, tracking, b.unit, b.description ?? null],
      );
      await audit(db, req.admin!.sub, 'device_model.create', 'device_model', r.rows[0]!.id, b);
      return (await db.query(`${MODEL_SELECT} WHERE id = $1`, [r.rows[0]!.id])).rows[0];
    });
    res.status(201).json(row);
  }),
);

devicesRouter.patch(
  '/device-models/:id',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    // partial() giữ default() → bỏ trường không gửi để không ghi đè đơn vị / trạng thái
    const sent = (k: string) => req.body && Object.prototype.hasOwnProperty.call(req.body, k);
    const b = modelInput.partial().parse(req.body);
    const cols: Record<string, unknown> = {
      type: b.type,
      brand: b.brand,
      model: b.model,
      cost_price: b.costPrice,
      sale_price: b.salePrice,
      warranty_months: b.warrantyMonths,
      is_active: b.isActive,
      unit: sent('unit') ? b.unit : undefined,
      description: sent('description') ? (b.description ?? null) : undefined,
    };
    const set = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (b.tracking) {
      // Đổi serial ↔ số lượng chỉ khi chưa có máy / chưa xuất nhập (tránh lệch tồn kho)
      const used = await withAdmin((db) =>
        db.query('SELECT 1 FROM device_models m WHERE m.id = $1 AND m.tracking <> $2 AND (EXISTS (SELECT 1 FROM devices WHERE model_id = m.id) OR EXISTS (SELECT 1 FROM supply_moves WHERE model_id = m.id))', [id, b.tracking]),
      );
      if (used.rowCount) throw new HttpError(409, 'Mặt hàng đã có máy / xuất nhập kho — không đổi cách tính kho được');
      set.push(['tracking', b.tracking]);
    }
    const row = await withAdmin(async (db) => {
      if (set.length) {
        const r = await db.query(`UPDATE device_models SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [
          id,
          ...set.map(([, v]) => v),
        ]);
        if (!r.rowCount) throw notFound('Không tìm thấy mẫu máy');
      }
      await audit(db, req.admin!.sub, 'device_model.update', 'device_model', id, b);
      const out = (await db.query(`${MODEL_SELECT} WHERE id = $1`, [id])).rows[0];
      if (!out) throw notFound('Không tìm thấy mẫu máy');
      return out;
    });
    res.json(row);
  }),
);

// ---------- Máy ----------

const DEVICE_SELECT = `
  SELECT d.id, d.serial, d.status, d.ownership, d.tenant_id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode",
         d.model_id AS "modelId", m.type, m.brand, m.model, d.cost_price AS "costPrice", d.sold_price AS "soldPrice",
         d.invoice_id AS "invoiceId", i.code AS "invoiceCode", i.status AS "invoiceStatus",
         d.sold_at AS "soldAt", d.warranty_until AS "warrantyUntil", d.repair_since AS "repairSince",
         d.loan_for_id AS "loanForId", lf.serial AS "loanForSerial",
         (SELECT l.id FROM devices l WHERE l.loan_for_id = d.id AND l.ownership = 'loan' LIMIT 1) AS "loanDeviceId",
         (SELECT l.serial FROM devices l WHERE l.loan_for_id = d.id AND l.ownership = 'loan' LIMIT 1) AS "loanDeviceSerial",
         d.note, d.created_at AS "createdAt", d.updated_at AS "updatedAt"
  FROM devices d
  JOIN device_models m ON m.id = d.model_id
  LEFT JOIN tenants t ON t.id = d.tenant_id
  LEFT JOIN invoices i ON i.id = d.invoice_id
  LEFT JOIN devices lf ON lf.id = d.loan_for_id`;

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  tenantId: z.uuid().optional(),
  modelId: z.uuid().optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: offsetParam,
});

export async function listDevices(db: Db, q: z.infer<typeof listQuery>) {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (q.status) add('d.status = ?', q.status);
  if (q.tenantId) add('d.tenant_id = ?', q.tenantId);
  if (q.modelId) add('d.model_id = ?', q.modelId);
  if (q.search) add(`(d.serial ILIKE ? OR m.model ILIKE $${params.length + 1} OR m.brand ILIKE $${params.length + 1})`, `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM devices d JOIN device_models m ON m.id = d.model_id ${cond}`, params)).rows[0]!.n;
  params.push(q.limit, q.offset);
  const rows = (await db.query(`${DEVICE_SELECT} ${cond} ORDER BY d.updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params)).rows;
  return { rows, total };
}

devicesRouter.get(
  '/devices',
  route(async (req, res) => {
    const q = listQuery.parse(req.query);
    const { rows, total } = await withAdmin((db) => listDevices(db, q));
    setTotal(res, total);
    res.json(rows);
  }),
);

devicesRouter.get(
  '/devices/alerts',
  route(async (_req, res) => {
    res.json(
      await withAdmin(async (db) => ({
        longRepairs: (
          await db.query(`${DEVICE_SELECT} WHERE d.status = 'repairing' AND d.repair_since < now() - make_interval(days => $1) ORDER BY d.repair_since`, [
            REPAIR_ALERT_DAYS,
          ])
        ).rows,
        warrantyEnding: (
          await db.query(
            `${DEVICE_SELECT} WHERE d.ownership = 'sold' AND d.warranty_until BETWEEN now() AND now() + make_interval(days => $1) ORDER BY d.warranty_until`,
            [WARRANTY_ALERT_DAYS],
          )
        ).rows,
      })),
    );
  }),
);

async function getDevice(db: Db, id: string, lock = false) {
  if (lock) await db.query('SELECT 1 FROM devices WHERE id = $1 FOR UPDATE', [id]);
  const d = (await db.query(`${DEVICE_SELECT} WHERE d.id = $1`, [id])).rows[0];
  if (!d) throw notFound('Không tìm thấy thiết bị');
  return d as Record<string, any>;
}

devicesRouter.get(
  '/devices/:id',
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const out = await withAdmin(async (db) => ({
      ...(await getDevice(db, id)),
      events: (
        await db.query(
          `SELECT e.id, e.type, e.note, e.data, e.photos, e.created_at AS "createdAt", t.name AS "tenantName", a.name AS "actorName"
           FROM device_events e LEFT JOIN tenants t ON t.id = e.tenant_id LEFT JOIN admin_users a ON a.id = e.actor_id
           WHERE e.device_id = $1 ORDER BY e.created_at DESC, e.id`,
          [id],
        )
      ).rows,
    }));
    res.json(out);
  }),
);

async function event(db: Db, deviceId: string, tenantId: string | null, type: string, actorId: string, note: string | null = null, data: object = {}) {
  await db.query('INSERT INTO device_events (device_id, tenant_id, type, note, data, actor_id) VALUES ($1, $2, $3, $4, $5, $6)', [
    deviceId,
    tenantId,
    type,
    note,
    JSON.stringify(data),
    actorId,
  ]);
}

const serialText = z.string().trim().min(3, 'Serial quá ngắn').max(64);

const bulkInput = z
  .object({
    modelId: z.uuid(),
    /** Nhập theo serial (quét / dán). */
    serials: z.array(serialText).min(1).max(500).optional(),
    /** Hoặc nhập theo số lượng: mỗi máy được cấp mã tạm KSN-…, điền serial thật sau. */
    qty: z.number().int().min(1).max(500).optional(),
    costPrice: money.optional(),
    note,
  })
  .refine((b) => !!b.serials !== !!b.qty, 'Gửi danh sách serial hoặc số lượng (một trong hai)');

// Bỏ I, O, 0, 1 cho dễ đọc khi dán tem / đọc qua điện thoại
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Mã tạm KSN-yyMMdd-XXXXX cho máy chưa có serial (ngày nhập + 5 ký tự ngẫu nhiên). */
function tempSerial(): string {
  const d = new Date(Date.now() + 7 * 3_600_000).toISOString(); // giờ Việt Nam
  const day = d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10);
  let r = '';
  for (let i = 0; i < 5; i++) r += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return `${TEMP_SERIAL_PREFIX}${day}-${r}`;
}

devicesRouter.post(
  '/devices/bulk',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = bulkInput.parse(req.body);
    const serials = b.serials ? [...new Set(b.serials.map((s) => s.toUpperCase()))] : [];
    if (b.qty) {
      // Mã tạm gần như không trùng (32^5 mỗi ngày) — vẫn sinh dư rồi lọc trùng cho chắc
      const set = new Set<string>();
      while (set.size < b.qty) set.add(tempSerial());
      serials.push(...set);
    }
    const out = await withAdmin(async (db) => {
      const model = (await db.query<{ cost_price: number; tracking: string }>('SELECT cost_price, tracking FROM device_models WHERE id = $1', [b.modelId])).rows[0];
      if (!model) throw notFound('Không tìm thấy mẫu máy');
      if (model.tracking !== 'serial') throw new HttpError(409, 'Vật tư tính theo số lượng — dùng "Nhập kho" của mặt hàng, không nhập serial');
      const dup = await db.query<{ serial: string }>('SELECT serial FROM devices WHERE serial = ANY($1)', [serials]);
      if (dup.rowCount) throw new HttpError(409, `Serial đã có trong kho: ${dup.rows.map((r) => r.serial).join(', ')}`);
      const ids: string[] = [];
      for (const serial of serials) {
        const r = await db.query<{ id: string }>('INSERT INTO devices (model_id, serial, cost_price, note) VALUES ($1, $2, $3, $4) RETURNING id', [
          b.modelId,
          serial,
          b.costPrice ?? model.cost_price,
          b.note ?? null,
        ]);
        ids.push(r.rows[0]!.id);
        await event(db, r.rows[0]!.id, null, 'stocked', req.admin!.sub, b.note ?? null);
      }
      await audit(db, req.admin!.sub, 'device.bulk_stock', 'device_model', b.modelId, { count: ids.length, bySerial: !b.qty });
      return { created: ids.length, ids };
    });
    res.status(201).json(out);
  }),
);

const sellInput = z.object({
  tenantId: z.uuid(),
  items: z.array(z.object({ deviceId: z.uuid(), price: money.optional() })).min(1).max(50),
  /** false = tặng kèm / đã thu ngoài hệ thống → không tạo hoá đơn. */
  createInvoice: z.boolean().default(true),
  note,
});

devicesRouter.post(
  '/devices/sell',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = sellInput.parse(req.body);
    const out = await withAdmin(async (db) => {
      const t = await db.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [b.tenantId]);
      if (!t.rows[0]) throw notFound('Không tìm thấy cửa hàng');
      const rows: { id: string; serial: string; price: number; warranty: number; label: string }[] = [];
      for (const it of b.items) {
        const r = await db.query<{ id: string; serial: string; status: string; sale_price: number; warranty_months: number; brand: string; model: string }>(
          `SELECT d.id, d.serial, d.status, m.sale_price, m.warranty_months, m.brand, m.model
           FROM devices d JOIN device_models m ON m.id = d.model_id WHERE d.id = $1 FOR UPDATE OF d`,
          [it.deviceId],
        );
        const d = r.rows[0];
        if (!d) throw notFound('Không tìm thấy thiết bị');
        if (d.status !== 'in_stock') throw new HttpError(409, `Máy ${d.serial} không còn trong kho`);
        rows.push({ id: d.id, serial: d.serial, price: it.price ?? d.sale_price, warranty: d.warranty_months, label: `${d.brand} ${d.model}` });
      }
      const invoice = b.createInvoice
        ? await createInvoice(db, {
            tenantId: b.tenantId,
            lines: rows.map((r) => ({ type: 'device_sale', description: `${r.label} · SN ${r.serial} · BH ${r.warranty} tháng`, qty: 1, unitPrice: r.price })),
            note: b.note ?? null,
            createdBy: req.admin!.sub,
            dueDays: 7,
          })
        : null;
      for (const r of rows) {
        await db.query(
          `UPDATE devices SET status = 'installed', ownership = 'sold', tenant_id = $2, sold_price = $3, invoice_id = $4, sold_at = now(),
             warranty_until = now() + make_interval(months => $5) WHERE id = $1`,
          [r.id, b.tenantId, r.price, invoice?.id ?? null, r.warranty],
        );
        await event(db, r.id, b.tenantId, 'sold', req.admin!.sub, b.note ?? null, { price: r.price, invoiceCode: invoice?.code ?? null });
      }
      await audit(db, req.admin!.sub, 'device.sell', 'tenant', b.tenantId, { devices: rows.map((r) => r.serial), invoice: invoice?.code });
      return { invoice, devices: rows.map((r) => r.id) };
    });
    res.status(201).json(out);
  }),
);

const warrantyInInput = z.object({ note, loanDeviceId: z.uuid().nullish() });

devicesRouter.post(
  '/devices/:id/warranty-in',
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const b = warrantyInInput.parse(req.body ?? {});
    const out = await withAdmin(async (db) => {
      const d = await getDevice(db, id, true);
      if (d['status'] !== 'installed' || d['ownership'] !== 'sold') throw new HttpError(409, 'Chỉ nhận bảo hành máy đã bán đang dùng tại shop');
      const inWarranty = d['warrantyUntil'] && new Date(d['warrantyUntil']).getTime() > Date.now();
      await db.query("UPDATE devices SET status = 'repairing', repair_since = now() WHERE id = $1", [id]);
      await event(db, id, d['tenantId'], 'warranty_in', req.admin!.sub, b.note ?? null, { inWarranty });
      if (b.loanDeviceId) {
        const l = await getDevice(db, b.loanDeviceId, true);
        if (l['status'] !== 'in_stock') throw new HttpError(409, `Máy cho mượn ${l['serial']} không còn trong kho`);
        await db.query("UPDATE devices SET status = 'installed', ownership = 'loan', tenant_id = $2, loan_for_id = $3 WHERE id = $1", [
          l['id'],
          d['tenantId'],
          id,
        ]);
        await event(db, l['id'], d['tenantId'], 'loaned', req.admin!.sub, `Cho mượn thay máy ${d['serial']}`, { forDeviceId: id });
      }
      await audit(db, req.admin!.sub, 'device.warranty_in', 'device', id, b);
      return getDevice(db, id);
    });
    res.json(out);
  }),
);

const warrantyOutInput = z.object({
  note,
  /** Lỗi do người dùng / hết bảo hành → thu phí sửa (tạo hoá đơn service). */
  repairFee: money.default(0),
});

devicesRouter.post(
  '/devices/:id/warranty-out',
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const b = warrantyOutInput.parse(req.body ?? {});
    const out = await withAdmin(async (db) => {
      const d = await getDevice(db, id, true);
      if (d['status'] !== 'repairing') throw new HttpError(409, 'Máy không ở trạng thái đang bảo hành');
      await db.query("UPDATE devices SET status = 'installed', repair_since = NULL WHERE id = $1", [id]);
      let invoice: { id: string; code: string; total: number } | null = null;
      if (b.repairFee > 0) {
        invoice = await createInvoice(db, {
          tenantId: d['tenantId'],
          lines: [{ type: 'service', description: `Phí sửa chữa ${d['brand']} ${d['model']} · SN ${d['serial']}`, qty: 1, unitPrice: b.repairFee }],
          note: b.note ?? null,
          createdBy: req.admin!.sub,
        });
      }
      await event(db, id, d['tenantId'], 'warranty_out', req.admin!.sub, b.note ?? null, { repairFee: b.repairFee, invoiceCode: invoice?.code ?? null });
      // Thu hồi máy cho mượn về kho
      const loans = await db.query<{ id: string }>("SELECT id FROM devices WHERE loan_for_id = $1 AND ownership = 'loan' FOR UPDATE", [id]);
      for (const l of loans.rows) {
        await db.query("UPDATE devices SET status = 'in_stock', ownership = 'stock', tenant_id = NULL, loan_for_id = NULL WHERE id = $1", [l.id]);
        await event(db, l.id, d['tenantId'], 'loan_returned', req.admin!.sub, `Thu hồi khi trả máy ${d['serial']}`);
      }
      await audit(db, req.admin!.sub, 'device.warranty_out', 'device', id, { ...b, invoice: invoice?.code });
      return { ...(await getDevice(db, id)), invoice };
    });
    res.json(out);
  }),
);

const disposeInput = z.object({ to: z.enum(['returned', 'retired']), note });

devicesRouter.post(
  '/devices/:id/dispose',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const b = disposeInput.parse(req.body);
    const out = await withAdmin(async (db) => {
      const d = await getDevice(db, id, true);
      if (d['status'] !== 'in_stock') throw new HttpError(409, 'Chỉ trả nhà phân phối / thanh lý máy đang trong kho');
      await db.query('UPDATE devices SET status = $2 WHERE id = $1', [id, b.to]);
      await event(db, id, null, b.to, req.admin!.sub, b.note ?? null);
      await audit(db, req.admin!.sub, `device.${b.to}`, 'device', id, b);
      return getDevice(db, id);
    });
    res.json(out);
  }),
);

devicesRouter.patch(
  '/devices/:id/serial',
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const serial = serialText.parse(req.body?.serial).toUpperCase();
    if (serial.startsWith(TEMP_SERIAL_PREFIX)) throw new HttpError(400, `Serial thật không bắt đầu bằng ${TEMP_SERIAL_PREFIX}`);
    const out = await withAdmin(async (db) => {
      const d = await getDevice(db, id, true);
      if (d['serial'] === serial) return d;
      const dup = await db.query('SELECT 1 FROM devices WHERE serial = $1 AND id <> $2', [serial, id]);
      if (dup.rowCount) throw new HttpError(409, `Serial ${serial} đã có trong kho`);
      await db.query('UPDATE devices SET serial = $2 WHERE id = $1', [id, serial]);
      await event(db, id, d['tenantId'], 'note', req.admin!.sub, `Đổi serial ${d['serial']} → ${serial}`);
      await audit(db, req.admin!.sub, 'device.serial', 'device', id, { from: d['serial'], to: serial });
      return getDevice(db, id);
    });
    res.json(out);
  }),
);

devicesRouter.post(
  '/devices/:id/notes',
  route(async (req, res) => {
    const id = uuid(req.params['id']);
    const b = z.object({ note: z.string().trim().min(1, 'Nhập ghi chú').max(1000) }).parse(req.body);
    await withAdmin(async (db) => {
      const d = await getDevice(db, id);
      await event(db, id, d['tenantId'], 'note', req.admin!.sub, b.note);
    });
    res.status(201).json({ ok: true });
  }),
);
