/**
 * Danh mục thiết bị & vật tư (bước G+, migration 025):
 * - POST /admin/device-models/:id/image        thân request là file ảnh (jpeg|png|webp, ≤ 3 MB) → ảnh đại diện mặt hàng
 * - GET  /admin/device-models/image/:file      tải ảnh (cần đăng nhập Admin / kỹ thuật viên)
 * - POST /admin/supplies/stock-in              nhập kho vật tư { modelId, qty, costPrice?, note }
 * - POST /admin/supplies/sell                  bán vật tư cho shop { tenantId, items: [{ modelId, qty, price? }], createInvoice, note }
 * - GET  /admin/supplies/moves?tenantId&modelId lịch sử xuất nhập
 * Máy có serial vẫn nhập / bán qua modules/devices.ts.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import express, { Router } from 'express';
import { z } from 'zod';
import { createInvoice } from '../billing/service.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { audit } from './audit.js';
import { imageExt, uploadsDir } from './device-photos.js';

export const suppliesRouter = Router();
suppliesRouter.use(requireAdmin());

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const money = z.number().int().min(0).max(1_000_000_000);
const note = z
  .string()
  .trim()
  .max(1000)
  .transform((s) => s || null)
  .nullish();

export const modelImageDir = () => join(uploadsDir(), 'device-models');

suppliesRouter.post(
  '/device-models/:id/image',
  requireAdmin('super_admin'),
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_IMAGE_BYTES }),
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, 'Gửi ảnh JPEG / PNG / WEBP (tối đa 3 MB)');
    const ext = imageExt(body);
    if (!ext) throw new HttpError(400, 'File không phải ảnh JPEG / PNG / WEBP');
    const file = `${randomUUID()}.${ext}`;
    const old = await withAdmin(async (db) => {
      const r = await db.query<{ image: string | null }>('SELECT image FROM device_models WHERE id = $1 FOR UPDATE', [id]);
      if (!r.rows[0]) throw notFound('Không tìm thấy mặt hàng');
      await mkdir(modelImageDir(), { recursive: true });
      await writeFile(join(modelImageDir(), file), body);
      await db.query('UPDATE device_models SET image = $2 WHERE id = $1', [id, file]);
      await audit(db, req.admin!.sub, 'device_model.image', 'device_model', id, { file });
      return r.rows[0].image;
    });
    // Ảnh cũ không còn ai dùng
    if (old && IMAGE_RE.test(old)) await unlink(join(modelImageDir(), old)).catch(() => undefined);
    res.status(201).json({ image: file });
  }),
);

suppliesRouter.get(
  '/device-models/image/:file',
  route(async (req, res) => {
    const file = String(req.params['file']);
    if (!IMAGE_RE.test(file)) throw notFound('Không tìm thấy ảnh');
    const known = await withAdmin((db) => db.query('SELECT 1 FROM device_models WHERE image = $1', [file]));
    const path = join(modelImageDir(), file);
    if (!known.rowCount || !existsSync(path)) throw notFound('Không tìm thấy ảnh');
    res.set('cache-control', 'private, max-age=604800, immutable');
    res.sendFile(path);
  }),
);

/** Khoá và đọc mặt hàng vật tư (tracking = quantity). */
async function lockSupply(db: import('../db/pool.js').Db, modelId: string) {
  const r = await db.query<{ id: string; brand: string; model: string; unit: string; tracking: string; stock_qty: number; sale_price: number; cost_price: number }>(
    'SELECT id, brand, model, unit, tracking, stock_qty, sale_price, cost_price FROM device_models WHERE id = $1 FOR UPDATE',
    [modelId],
  );
  const m = r.rows[0];
  if (!m) throw notFound('Không tìm thấy mặt hàng');
  if (m.tracking !== 'quantity') throw new HttpError(409, `${m.brand} ${m.model} là máy có serial — nhập / bán theo từng máy ở trang Thiết bị`);
  return m;
}

const stockInInput = z.object({
  modelId: z.uuid(),
  qty: z.number().int().min(1).max(100_000),
  /** Giá nhập lần này — có thì cập nhật giá nhập của mặt hàng. */
  costPrice: money.optional(),
  note,
});

suppliesRouter.post(
  '/supplies/stock-in',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = stockInInput.parse(req.body);
    const out = await withAdmin(async (db) => {
      const m = await lockSupply(db, b.modelId);
      const price = b.costPrice ?? m.cost_price;
      await db.query('UPDATE device_models SET stock_qty = stock_qty + $2, cost_price = $3 WHERE id = $1', [m.id, b.qty, price]);
      await db.query(
        "INSERT INTO supply_moves (model_id, kind, qty, unit_price, note, actor_id) VALUES ($1, 'stock_in', $2, $3, $4, $5)",
        [m.id, b.qty, price, b.note ?? null, req.admin!.sub],
      );
      await audit(db, req.admin!.sub, 'supply.stock_in', 'device_model', m.id, { qty: b.qty, costPrice: price });
      return { stockQty: m.stock_qty + b.qty };
    });
    res.status(201).json(out);
  }),
);

const sellInput = z.object({
  tenantId: z.uuid(),
  items: z.array(z.object({ modelId: z.uuid(), qty: z.number().int().min(1).max(10_000), price: money.optional() })).min(1).max(30),
  /** false = tặng kèm / đã thu ngoài hệ thống → không tạo hoá đơn. */
  createInvoice: z.boolean().default(true),
  note,
});

suppliesRouter.post(
  '/supplies/sell',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = sellInput.parse(req.body);
    const out = await withAdmin(async (db) => {
      const t = await db.query('SELECT 1 FROM tenants WHERE id = $1', [b.tenantId]);
      if (!t.rowCount) throw notFound('Không tìm thấy cửa hàng');
      // Gộp dòng trùng mặt hàng, khoá theo thứ tự id để 2 lần bán cùng lúc không kẹt nhau
      const merged = new Map<string, { qty: number; price?: number }>();
      for (const it of b.items) {
        const cur = merged.get(it.modelId);
        merged.set(it.modelId, { qty: (cur?.qty ?? 0) + it.qty, price: it.price ?? cur?.price });
      }
      const lines: { id: string; label: string; unit: string; qty: number; price: number }[] = [];
      for (const [modelId, it] of [...merged].sort(([a], [c]) => a.localeCompare(c))) {
        const m = await lockSupply(db, modelId);
        if (m.stock_qty < it.qty) throw new HttpError(409, `${m.brand} ${m.model} chỉ còn ${m.stock_qty} ${m.unit} trong kho`);
        lines.push({ id: m.id, label: `${m.brand} ${m.model}`, unit: m.unit, qty: it.qty, price: it.price ?? m.sale_price });
      }
      const invoice = b.createInvoice
        ? await createInvoice(db, {
            tenantId: b.tenantId,
            lines: lines.map((l) => ({ type: 'device_sale', description: `${l.label} (${l.unit})`, qty: l.qty, unitPrice: l.price })),
            note: b.note ?? null,
            createdBy: req.admin!.sub,
            dueDays: 7,
          })
        : null;
      for (const l of lines) {
        await db.query('UPDATE device_models SET stock_qty = stock_qty - $2 WHERE id = $1', [l.id, l.qty]);
        await db.query(
          "INSERT INTO supply_moves (model_id, tenant_id, kind, qty, unit_price, invoice_id, note, actor_id) VALUES ($1, $2, 'sale', $3, $4, $5, $6, $7)",
          [l.id, b.tenantId, -l.qty, l.price, invoice?.id ?? null, b.note ?? null, req.admin!.sub],
        );
      }
      await audit(db, req.admin!.sub, 'supply.sell', 'tenant', b.tenantId, { items: lines.map((l) => `${l.label} × ${l.qty}`), invoice: invoice?.code });
      return { invoice, total: lines.reduce((s, l) => s + l.qty * l.price, 0) };
    });
    res.status(201).json(out);
  }),
);

const movesQuery = z.object({
  tenantId: z.uuid().optional(),
  modelId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

suppliesRouter.get(
  '/supplies/moves',
  route(async (req, res) => {
    const q = movesQuery.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.tenantId) where.push(`s.tenant_id = $${params.push(q.tenantId)}`);
    if (q.modelId) where.push(`s.model_id = $${params.push(q.modelId)}`);
    params.push(q.limit);
    const rows = await withAdmin(
      async (db) =>
        (
          await db.query(
            `SELECT s.id, s.kind, s.qty, s.unit_price AS "unitPrice", s.note, s.created_at AS "createdAt",
                    s.model_id AS "modelId", m.brand, m.model, m.unit, m.image,
                    s.tenant_id AS "tenantId", t.name AS "tenantName", i.id AS "invoiceId", i.code AS "invoiceCode", a.name AS "actorName"
             FROM supply_moves s
             JOIN device_models m ON m.id = s.model_id
             LEFT JOIN tenants t ON t.id = s.tenant_id
             LEFT JOIN invoices i ON i.id = s.invoice_id
             LEFT JOIN admin_users a ON a.id = s.actor_id
             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
             ORDER BY s.created_at DESC LIMIT $${params.length}`,
            params,
          )
        ).rows,
    );
    res.json(rows);
  }),
);
