/**
 * Admin: webhook ngân hàng của từng shop (bước F).
 * - GET    /admin/tenants/:id/bank-webhook  trạng thái (đã cấu hình chưa, 4 ký tự cuối key, lần cuối nhận)
 * - POST   /admin/tenants/:id/bank-webhook  cấp key mới (trả key MỘT lần) — thay key cũ
 * - DELETE /admin/tenants/:id/bank-webhook  tắt
 * - GET    /admin/tenants/:id/bank-events   20 giao dịch gần nhất
 */
import { Router } from 'express';
import { z } from 'zod';
import { getShopWebhook, issueShopWebhookKey } from '../bank/shop.js';
import { withAdmin, type Db } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { notFound, route } from '../http/errors.js';
import { audit } from './audit.js';

export const bankWebhooksRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
bankWebhooksRouter.use(requireAdmin('super_admin'));

const tenantId = (raw: unknown) => z.uuid('Mã cửa hàng không hợp lệ').parse(raw);

async function assertTenant(db: Db, id: string) {
  const r = await db.query('SELECT 1 FROM tenants WHERE id = $1', [id]);
  if (!r.rowCount) throw notFound('Không tìm thấy cửa hàng');
}

bankWebhooksRouter.get(
  '/tenants/:id/bank-webhook',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    res.json(
      await withAdmin(async (db) => {
        await assertTenant(db, id);
        return getShopWebhook(db, id);
      }),
    );
  }),
);

bankWebhooksRouter.post(
  '/tenants/:id/bank-webhook',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    const out = await withAdmin(async (db) => {
      await assertTenant(db, id);
      const apiKey = await issueShopWebhookKey(db, id, req.admin!.sub);
      await audit(db, req.admin!.sub, 'tenant.bank_webhook_issue', 'tenant', id, { keyHint: apiKey.slice(-4) });
      return { apiKey, path: '/webhooks/sepay/shop', ...(await getShopWebhook(db, id)) };
    });
    res.status(201).json(out);
  }),
);

bankWebhooksRouter.delete(
  '/tenants/:id/bank-webhook',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    await withAdmin(async (db) => {
      await assertTenant(db, id);
      await db.query('DELETE FROM tenant_bank_webhooks WHERE tenant_id = $1', [id]);
      await audit(db, req.admin!.sub, 'tenant.bank_webhook_delete', 'tenant', id, {});
    });
    res.json({ ok: true });
  }),
);

bankWebhooksRouter.get(
  '/tenants/:id/bank-events',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    const rows = await withAdmin(
      async (db) =>
        (
          await db.query(
            `SELECT id, amount, description, order_code AS "orderCode", transacted_at AS "transactedAt"
             FROM pos_bank_events WHERE tenant_id = $1 ORDER BY id DESC LIMIT 20`,
            [id],
          )
        ).rows,
    );
    res.json(rows);
  }),
);
