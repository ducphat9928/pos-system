/**
 * Admin: trang Tổng quan (ADMIN_PLAN mục 6).
 * - GET /admin/overview   MRR, số shop theo trạng thái, tiền cước đã thu, hoá đơn chờ thu, shop sắp hết hạn, tin lỗi, thiết bị cần xử lý
 *
 * MRR = tổng giá gói quy về 1 tháng (6 tháng ÷ 6, năm ÷ 12) của các gói đã trả tiền (subscriptions.status = 'active')
 * mà shop còn là khách: đang dùng, ân hạn, khoá mềm. Phần của shop ân hạn / khoá mềm tách riêng là "MRR rủi ro".
 * Mốc tháng tính theo giờ Việt Nam.
 */
import { Router } from 'express';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { route } from '../http/errors.js';

export const overviewRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
overviewRouter.use(requireAdmin('super_admin'));

const TZ = 'Asia/Ho_Chi_Minh';
const EXPIRING_DAYS = 7;
const REPAIR_OVERDUE_DAYS = 7;
const WARRANTY_SOON_DAYS = 30;

overviewRouter.get(
  '/overview',
  route(async (_req, res) => {
    const data = await withAdmin(async (db) => {
      const mrr = await db.query<{ mrr: number; atRisk: number; payingTenants: number }>(
        `SELECT COALESCE(ROUND(SUM(m.monthly)), 0)::bigint AS mrr,
                COALESCE(ROUND(SUM(m.monthly) FILTER (WHERE m.status <> 'active')), 0)::bigint AS "atRisk",
                COUNT(*)::int AS "payingTenants"
         FROM (
           SELECT t.status,
                  s.price::numeric / CASE s.billing_cycle WHEN 'monthly' THEN 1 WHEN 'semiannual' THEN 6 ELSE 12 END AS monthly
           FROM subscriptions s JOIN tenants t ON t.id = s.tenant_id
           WHERE s.status = 'active' AND t.status IN ('active', 'overdue_grace', 'soft_locked')
         ) m`,
      );

      const statuses = await db.query<{ status: string; n: number }>('SELECT status, COUNT(*)::int AS n FROM tenants GROUP BY status');

      const revenue = await db.query<{ thisMonth: number; lastMonth: number; newTenants: number }>(
        `WITH m AS (SELECT date_trunc('month', now() AT TIME ZONE '${TZ}') AS m0)
         SELECT
           (SELECT COALESCE(SUM(amount), 0)::bigint FROM billing_payments, m
             WHERE received_at >= m.m0 AT TIME ZONE '${TZ}') AS "thisMonth",
           (SELECT COALESCE(SUM(amount), 0)::bigint FROM billing_payments, m
             WHERE received_at >= (m.m0 - interval '1 month') AT TIME ZONE '${TZ}' AND received_at < m.m0 AT TIME ZONE '${TZ}') AS "lastMonth",
           (SELECT COUNT(*)::int FROM tenants, m WHERE created_at >= m.m0 AT TIME ZONE '${TZ}') AS "newTenants"`,
      );

      const invoices = await db.query<{ count: number; amount: number; overdue: number }>(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(total - paid_amount), 0)::bigint AS amount,
                COUNT(*) FILTER (WHERE due_date < now())::int AS overdue
         FROM invoices WHERE status = 'open'`,
      );

      const expiring = await db.query(
        `SELECT t.id AS "tenantId", t.code, t.name, t.phone, t.status AS "tenantStatus",
                p.name AS "planName", s.status AS "subscriptionStatus", s.billing_cycle AS "billingCycle", s.price,
                s.current_period_end AS "periodEnd",
                EXISTS (SELECT 1 FROM invoices i WHERE i.tenant_id = t.id AND i.status = 'open') AS "hasOpenInvoice"
         FROM subscriptions s
         JOIN tenants t ON t.id = s.tenant_id
         JOIN plans p ON p.id = s.plan_id
         WHERE s.status <> 'cancelled' AND t.status NOT IN ('archived', 'cancelled')
           AND s.current_period_end < now() + make_interval(days => $1)
           AND s.current_period_end >= now() - interval '8 days'
         ORDER BY s.current_period_end
         LIMIT 50`,
        [EXPIRING_DAYS],
      );

      const alerts = await db.query<{ failedMessages: number; repairOverdue: number; warrantySoon: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM notifications WHERE status = 'failed' AND created_at >= now() - interval '30 days') AS "failedMessages",
           (SELECT COUNT(*)::int FROM devices WHERE status = 'repairing' AND repair_since < now() - make_interval(days => $1)) AS "repairOverdue",
           (SELECT COUNT(*)::int FROM devices WHERE ownership = 'sold' AND warranty_until BETWEEN now() AND now() + make_interval(days => $2)) AS "warrantySoon"`,
        [REPAIR_OVERDUE_DAYS, WARRANTY_SOON_DAYS],
      );

      return {
        mrr: mrr.rows[0]!.mrr,
        mrrAtRisk: mrr.rows[0]!.atRisk,
        payingTenants: mrr.rows[0]!.payingTenants,
        tenantsByStatus: Object.fromEntries(statuses.rows.map((r) => [r.status, r.n])),
        revenue: revenue.rows[0]!,
        openInvoices: invoices.rows[0]!,
        expiring: expiring.rows,
        alerts: alerts.rows[0]!,
      };
    });
    res.json(data);
  }),
);
