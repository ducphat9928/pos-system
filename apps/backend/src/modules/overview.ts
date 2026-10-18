/**
 * Admin: trang Tổng quan (ADMIN_PLAN mục 6).
 * - GET /admin/overview[?plan=<mã gói>]   MRR, số shop theo trạng thái, tiền cước đã thu, hoá đơn chờ thu, shop sắp hết hạn,
 *   tin lỗi, thiết bị cần xử lý, và số liệu 12 tháng cho biểu đồ
 *
 * MRR = tổng giá gói quy về 1 tháng (6 tháng ÷ 6, năm ÷ 12) của các gói đã trả tiền (subscriptions.status = 'active')
 * mà shop còn là khách: đang dùng, ân hạn, khoá mềm. Phần của shop ân hạn / khoá mềm tách riêng là "MRR rủi ro".
 * Mốc tháng tính theo giờ Việt Nam.
 *
 * Lọc theo gói (?plan=): shop thuộc gói của đăng ký đang hiệu lực; tiền thu / hoá đơn thuộc gói của dòng gói cước
 * trong hoá đơn (hoá đơn chỉ bán máy, dịch vụ → planId null, không vào gói nào). Mã gói lạ → coi như không lọc.
 * Cảnh báo (tin lỗi, thiết bị) không gắn với gói nên luôn tính toàn hệ thống.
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
const TREND_MONTHS = 12;

/** Gói cước của hoá đơn i = gói ở dòng gói cước đầu tiên (cột ip.plan_id). */
const INVOICE_PLAN = `LEFT JOIN LATERAL (
  SELECT ii.plan_id FROM invoice_items ii WHERE ii.invoice_id = i.id AND ii.type = 'subscription' ORDER BY ii.created_at LIMIT 1
) ip ON true`;
/** Gói cước của shop t = đăng ký đang hiệu lực, mỗi shop tối đa một (cột ls.plan_id). */
const TENANT_PLAN = `LEFT JOIN subscriptions ls ON ls.tenant_id = t.id AND ls.status <> 'cancelled'`;
/** Đầu tháng hiện tại theo giờ VN (timestamp không múi giờ). */
const M0 = `date_trunc('month', now() AT TIME ZONE '${TZ}')`;

overviewRouter.get(
  '/overview',
  route(async (req, res) => {
    const planCode = typeof req.query.plan === 'string' ? req.query.plan : '';
    const data = await withAdmin(async (db) => {
      const plans = await db.query<{ id: string; code: string; name: string }>('SELECT id, code, name FROM plans ORDER BY sort_order, created_at');
      const plan = plans.rows.find((p) => p.code === planCode) ?? null;
      const planId = plan?.id ?? null;

      const mrr = await db.query<{ planId: string; mrr: number; atRisk: number; payingTenants: number }>(
        `SELECT m.plan_id AS "planId",
                COALESCE(ROUND(SUM(m.monthly)), 0)::bigint AS mrr,
                COALESCE(ROUND(SUM(m.monthly) FILTER (WHERE m.status <> 'active')), 0)::bigint AS "atRisk",
                COUNT(*)::int AS "payingTenants"
         FROM (
           SELECT t.status, s.plan_id,
                  s.price::numeric / CASE s.billing_cycle WHEN 'monthly' THEN 1 WHEN 'semiannual' THEN 6 ELSE 12 END AS monthly
           FROM subscriptions s JOIN tenants t ON t.id = s.tenant_id
           WHERE s.status = 'active' AND t.status IN ('active', 'overdue_grace', 'soft_locked')
         ) m
         GROUP BY m.plan_id`,
      );
      const mrrRows = mrr.rows.filter((r) => !planId || r.planId === planId);
      const sum = (k: 'mrr' | 'atRisk' | 'payingTenants') => mrrRows.reduce((s, r) => s + r[k], 0);

      const statuses = await db.query<{ status: string; n: number }>(
        `SELECT t.status, COUNT(*)::int AS n FROM tenants t ${TENANT_PLAN}
         WHERE $1::uuid IS NULL OR ls.plan_id = $1
         GROUP BY t.status`,
        [planId],
      );

      const revenue = await db.query<{ thisMonth: number; lastMonth: number; newTenants: number }>(
        `SELECT
           (SELECT COALESCE(SUM(bp.amount), 0)::bigint FROM billing_payments bp JOIN invoices i ON i.id = bp.invoice_id ${INVOICE_PLAN}
             WHERE bp.received_at >= ${M0} AT TIME ZONE '${TZ}' AND ($1::uuid IS NULL OR ip.plan_id = $1)) AS "thisMonth",
           (SELECT COALESCE(SUM(bp.amount), 0)::bigint FROM billing_payments bp JOIN invoices i ON i.id = bp.invoice_id ${INVOICE_PLAN}
             WHERE bp.received_at >= (${M0} - interval '1 month') AT TIME ZONE '${TZ}' AND bp.received_at < ${M0} AT TIME ZONE '${TZ}'
               AND ($1::uuid IS NULL OR ip.plan_id = $1)) AS "lastMonth",
           (SELECT COUNT(*)::int FROM tenants t ${TENANT_PLAN}
             WHERE t.created_at >= ${M0} AT TIME ZONE '${TZ}' AND ($1::uuid IS NULL OR ls.plan_id = $1)) AS "newTenants"`,
        [planId],
      );

      const invoices = await db.query<{ count: number; amount: number; overdue: number }>(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(i.total - i.paid_amount), 0)::bigint AS amount,
                COUNT(*) FILTER (WHERE i.due_date < now())::int AS overdue
         FROM invoices i ${INVOICE_PLAN}
         WHERE i.status = 'open' AND ($1::uuid IS NULL OR ip.plan_id = $1)`,
        [planId],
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
           AND ($2::uuid IS NULL OR s.plan_id = $2)
         ORDER BY s.current_period_end
         LIMIT 50`,
        [EXPIRING_DAYS, planId],
      );

      const alerts = await db.query<{ failedMessages: number; repairOverdue: number; warrantySoon: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM notifications WHERE status = 'failed' AND created_at >= now() - interval '30 days') AS "failedMessages",
           (SELECT COUNT(*)::int FROM devices WHERE status = 'repairing' AND repair_since < now() - make_interval(days => $1)) AS "repairOverdue",
           (SELECT COUNT(*)::int FROM devices WHERE ownership = 'sold' AND warranty_until BETWEEN now() AND now() + make_interval(days => $2)) AS "warrantySoon"`,
        [REPAIR_OVERDUE_DAYS, WARRANTY_SOON_DAYS],
      );

      // ---- Biểu đồ: 12 tháng gần nhất (tính cả tháng này), chia theo gói ----
      const months = await db.query<{ month: string }>(
        `SELECT to_char(m, 'YYYY-MM') AS month
         FROM generate_series(${M0} - make_interval(months => $1 - 1), ${M0}, interval '1 month') m`,
        [TREND_MONTHS],
      );
      const since = `(${M0} - make_interval(months => $2 - 1)) AT TIME ZONE '${TZ}'`;
      const revenueTrend = await db.query<{ month: string; planId: string | null; value: number }>(
        `SELECT to_char(bp.received_at AT TIME ZONE '${TZ}', 'YYYY-MM') AS month, ip.plan_id AS "planId", SUM(bp.amount)::bigint AS value
         FROM billing_payments bp JOIN invoices i ON i.id = bp.invoice_id ${INVOICE_PLAN}
         WHERE bp.received_at >= ${since} AND ($1::uuid IS NULL OR ip.plan_id = $1)
         GROUP BY 1, 2`,
        [planId, TREND_MONTHS],
      );
      const tenantTrend = await db.query<{ month: string; planId: string | null; value: number }>(
        `SELECT to_char(t.created_at AT TIME ZONE '${TZ}', 'YYYY-MM') AS month, ls.plan_id AS "planId", COUNT(*)::int AS value
         FROM tenants t ${TENANT_PLAN}
         WHERE t.created_at >= ${since} AND ($1::uuid IS NULL OR ls.plan_id = $1)
         GROUP BY 1, 2`,
        [planId, TREND_MONTHS],
      );

      return {
        plans: plans.rows,
        plan: plan?.code ?? null,
        mrr: sum('mrr'),
        mrrAtRisk: sum('atRisk'),
        payingTenants: sum('payingTenants'),
        mrrByPlan: mrrRows.map((r) => ({ planId: r.planId, mrr: r.mrr, tenants: r.payingTenants })),
        tenantsByStatus: Object.fromEntries(statuses.rows.map((r) => [r.status, r.n])),
        revenue: revenue.rows[0]!,
        openInvoices: invoices.rows[0]!,
        expiring: expiring.rows,
        alerts: alerts.rows[0]!,
        trend: { months: months.rows.map((r) => r.month), revenue: revenueTrend.rows, newTenants: tenantTrend.rows },
      };
    });
    res.json(data);
  }),
);
