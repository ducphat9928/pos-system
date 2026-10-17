/**
 * Admin: hàng đợi tin nhắn tới chủ shop (Zalo ZNS, dự phòng SMS eSMS).
 * - GET  /admin/notifications?status=&tenantId=   100 tin gần nhất
 * - GET  /admin/notifications/config              đã cấu hình Zalo / mẫu nào chưa có ID / đã cấu hình SMS
 * - POST /admin/notifications/:id/retry           đưa tin lỗi / bỏ qua vào hàng đợi lại
 */
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';
import { toZnsPhone, znsConfigured } from '../notify/index.js';
import { smsConfigured } from '../notify/sms.js';
import { audit } from './audit.js';

export const notificationsRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
notificationsRouter.use(requireAdmin('super_admin'));

notificationsRouter.get(
  '/notifications/config',
  route(async (_req, res) => {
    res.json({
      configured: znsConfigured(),
      sms: smsConfigured(),
      templates: {
        renewal_reminder: !!config.ZNS_TEMPLATE_RENEWAL,
        payment_thanks: !!config.ZNS_TEMPLATE_PAID,
        overdue: !!config.ZNS_TEMPLATE_OVERDUE,
        data_purge: !!config.ZNS_TEMPLATE_PURGE,
      },
    });
  }),
);

notificationsRouter.get(
  '/notifications',
  route(async (req, res) => {
    const q = z
      .object({
        status: z.enum(['queued', 'sent', 'failed', 'skipped']).optional(),
        tenantId: z.uuid().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: offsetParam,
      })
      .parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.status) where.push(`n.status = $${params.push(q.status)}`);
    if (q.tenantId) where.push(`n.tenant_id = $${params.push(q.tenantId)}`);
    const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows, total } = await withAdmin(async (db) => {
      const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM notifications n ${cond}`, params)).rows[0]!.n;
      params.push(q.limit, q.offset);
      const r = await db.query(
        `SELECT n.id, n.channel, n.template, n.phone, n.preview, n.status, n.attempts, n.error, n.created_at AS "createdAt", n.sent_at AS "sentAt",
                t.id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode"
         FROM notifications n JOIN tenants t ON t.id = n.tenant_id
         ${cond} ORDER BY n.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return { rows: r.rows, total };
    });
    setTotal(res, total);
    res.json(rows);
  }),
);

notificationsRouter.post(
  '/notifications/:id/retry',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    await withAdmin(async (db) => {
      // Lấy lại SĐT hiện tại của shop (Admin có thể vừa sửa SĐT)
      const r = await db.query<{ phone: string | null; status: string }>(
        'SELECT t.phone, n.status FROM notifications n JOIN tenants t ON t.id = n.tenant_id WHERE n.id = $1',
        [id],
      );
      if (!r.rows[0]) throw new HttpError(404, 'Không tìm thấy tin nhắn');
      if (r.rows[0].status === 'sent') throw new HttpError(409, 'Tin đã gửi');
      const phone = toZnsPhone(r.rows[0].phone);
      if (!phone) throw new HttpError(409, 'Shop chưa có số điện thoại di động hợp lệ');
      await db.query("UPDATE notifications SET status = 'queued', attempts = 0, error = NULL, phone = $2 WHERE id = $1", [id, phone]);
      await audit(db, req.admin!.sub, 'notification.retry', 'notification', id);
    });
    res.json({ ok: true });
  }),
);
