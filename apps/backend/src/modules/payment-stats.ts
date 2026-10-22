/**
 * Admin: thống kê lượt thanh toán của các shop (từ dữ liệu máy POS đã đồng bộ cloud — sync_records).
 * - GET /admin/payment-stats?from&to&method&plan&search&minCount&sort&limit&offset
 *
 * Mỗi dòng = một shop: số lượt + số tiền thanh toán theo hình thức đang lọc (mặc định Chuyển khoản = vietqr),
 * kèm tổng mọi hình thức để tính tỉ lệ. Chỉ tính payment đã xác nhận của đơn đã thanh toán, chưa xoá;
 * ngày theo ngày tạo đơn giờ Việt Nam (giống báo cáo doanh thu ở cổng chủ shop).
 * Shop không bật đồng bộ cloud thì không có dữ liệu ở đây.
 */
import { Router } from 'express';
import { z } from 'zod';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';

export const paymentStatsRouter = Router();
paymentStatsRouter.use(requireAdmin('super_admin'));

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD');
const VN_DAY = "((o.data->>'created_at')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
const SORT = {
  count: '"count" DESC, amount DESC',
  amount: 'amount DESC, "count" DESC',
  share: '"share" DESC, "count" DESC',
} as const;

paymentStatsRouter.get(
  '/payment-stats',
  route(async (req, res) => {
    const q = z
      .object({
        from: isoDay,
        to: isoDay,
        /** all = mọi hình thức */
        method: z.enum(['vietqr', 'cash', 'card', 'all']).default('vietqr'),
        plan: z.string().trim().max(50).optional(),
        search: z.string().trim().max(100).optional(),
        minCount: z.coerce.number().int().min(1).max(1_000_000).default(1),
        sort: z.enum(['count', 'amount', 'share']).default('count'),
        limit: z.coerce.number().int().min(1).max(500).default(50),
        offset: offsetParam,
      })
      .parse(req.query);
    if (q.from > q.to) throw new HttpError(400, 'Khoảng ngày không hợp lệ');
    if (Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000) throw new HttpError(400, 'Xem tối đa 1 năm mỗi lần');

    const out = await withAdmin(async (db) => {
      const plans = (await db.query<{ code: string; name: string }>('SELECT code, name FROM plans ORDER BY sort_order, created_at')).rows;
      const params: unknown[] = [q.from, q.to, q.method === 'all' ? null : q.method, q.minCount];
      const where = ['a."count" >= $4'];
      if (q.plan) where.push(`pl.code = $${params.push(q.plan)}`);
      if (q.search) {
        const n = params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where.push(`(t.name ILIKE $${n} OR t.code ILIKE $${n} OR t.phone ILIKE $${n})`);
      }
      const filtered = `WITH pay AS (
          SELECT p.tenant_id, p.data->>'method' AS method, (p.data->>'amount')::bigint AS amount, (p.data->>'created_at')::timestamptz AS at
          FROM sync_records p
          JOIN sync_records o ON o.tenant_id = p.tenant_id AND o.entity = 'orders' AND o.id = p.data->>'order_id'
          WHERE p.entity = 'payments' AND p.deleted_at IS NULL AND p.data->>'status' = 'confirmed'
            AND o.deleted_at IS NULL AND o.data->>'status' = 'paid' AND ${VN_DAY} BETWEEN $1::date AND $2::date
        ), a AS (
          SELECT tenant_id,
                 count(*) FILTER (WHERE $3::text IS NULL OR method = $3)::int AS "count",
                 COALESCE(sum(amount) FILTER (WHERE $3::text IS NULL OR method = $3), 0)::bigint AS amount,
                 count(*)::int AS "allCount",
                 COALESCE(sum(amount), 0)::bigint AS "allAmount",
                 max(at) FILTER (WHERE $3::text IS NULL OR method = $3) AS "lastAt"
          FROM pay GROUP BY tenant_id
        ), f AS (
          SELECT t.id AS "tenantId", t.code, t.name, t.phone, t.status, pl.name AS "planName",
                 a."count", a.amount, a."allCount", a."allAmount", a."lastAt",
                 round(100.0 * a."count" / NULLIF(a."allCount", 0), 1)::float AS "share"
          FROM a
          JOIN tenants t ON t.id = a.tenant_id
          LEFT JOIN subscriptions ls ON ls.tenant_id = t.id AND ls.status <> 'cancelled'
          LEFT JOIN plans pl ON pl.id = ls.plan_id
          WHERE ${where.join(' AND ')}
        )`;
      const sum = (
        await db.query<{ shops: number; count: number; amount: number }>(
          `${filtered} SELECT count(*)::int AS shops, COALESCE(sum("count"), 0)::bigint AS "count", COALESCE(sum(amount), 0)::bigint AS amount FROM f`,
          params,
        )
      ).rows[0]!;
      const n = params.length;
      const rows = (
        await db.query<{ amount: number; allAmount: number } & Record<string, unknown>>(
          `${filtered} SELECT * FROM f ORDER BY ${SORT[q.sort]}, name LIMIT $${n + 1} OFFSET $${n + 2}`,
          [...params, q.limit, q.offset],
        )
      ).rows;
      return {
        plans,
        summary: {
          shops: sum.shops,
          count: Number(sum.count),
          amount: Number(sum.amount),
        },
        rows: rows.map((r) => ({
          ...r,
          amount: Number(r.amount),
          allAmount: Number(r.allAmount),
        })),
      };
    });
    setTotal(res, out.summary.shops);
    res.json(out);
  }),
);
