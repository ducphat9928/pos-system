/**
 * Admin: webhook ngân hàng của từng shop (bước F).
 * - GET    /admin/tenants/:id/bank-webhook  trạng thái (đã cấu hình chưa, 4 ký tự cuối key, lần cuối nhận)
 * - POST   /admin/tenants/:id/bank-webhook  cấp key mới (trả key MỘT lần) — thay key cũ
 * - POST   /admin/tenants/:id/bank-webhook/android  nhận tiền qua thông báo app MB trên máy Android của shop (thay SePay)
 * - DELETE /admin/tenants/:id/bank-webhook  tắt
 * - GET    /admin/tenants/:id/bank-events   20 giao dịch gần nhất
 * - GET    /admin/tenants/:id/bank-billing  cách thu phí loa đọc tiền (theo tháng / theo lượt) + số lượt tháng này
 * - PUT    /admin/tenants/:id/bank-billing  đặt chế độ + đơn giá (đổi chế độ → áp từ tháng sau)
 * - DELETE /admin/tenants/:id/bank-billing  thôi thu phí
 */
import { Router } from 'express';
import { z } from 'zod';
import { deleteBankBilling, getBankBilling, setBankBilling } from '../bank/billing.js';
import { getShopWebhook, issueShopWebhookKey, setAndroidNotifySource } from '../bank/shop.js';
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

bankWebhooksRouter.post(
  '/tenants/:id/bank-webhook/android',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    const out = await withAdmin(async (db) => {
      await assertTenant(db, id);
      await setAndroidNotifySource(db, id, req.admin!.sub);
      await audit(db, req.admin!.sub, 'tenant.bank_source_android', 'tenant', id, {});
      return getShopWebhook(db, id);
    });
    res.json(out);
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

const fee = z.coerce.number().int('Đơn giá phải là số nguyên').min(0, 'Đơn giá không âm').max(100_000_000, 'Đơn giá quá lớn');

bankWebhooksRouter.get(
  '/tenants/:id/bank-billing',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    res.json(
      await withAdmin(async (db) => {
        await assertTenant(db, id);
        return getBankBilling(db, id);
      }),
    );
  }),
);

bankWebhooksRouter.put(
  '/tenants/:id/bank-billing',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    const body = z.object({ mode: z.enum(['monthly', 'per_use']), monthlyFee: fee, perUseFee: fee }).parse(req.body);
    const out = await withAdmin(async (db) => {
      await assertTenant(db, id);
      await setBankBilling(db, id, body, req.admin!.sub);
      await audit(db, req.admin!.sub, 'tenant.bank_billing_set', 'tenant', id, body);
      return getBankBilling(db, id);
    });
    res.json(out);
  }),
);

bankWebhooksRouter.delete(
  '/tenants/:id/bank-billing',
  route(async (req, res) => {
    const id = tenantId(req.params['id']);
    await withAdmin(async (db) => {
      await assertTenant(db, id);
      await deleteBankBilling(db, id);
      await audit(db, req.admin!.sub, 'tenant.bank_billing_delete', 'tenant', id, {});
    });
    res.json({ ok: true });
  }),
);
