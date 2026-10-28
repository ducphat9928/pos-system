/**
 * Admin: thống kê lượt tiền vào (= lượt tính phí loa đọc tiền, một dòng pos_bank_events) theo ngày / tuần / tháng.
 * - GET /admin/bank-usage?from&to&group&search&sort&limit&offset   mọi shop: tổng theo kỳ + bảng shop nhiều lượt nhất
 * - GET /admin/tenants/:id/bank-usage?from&to&group                 một shop: số lượt từng kỳ (+ hoá đơn tháng đã chốt)
 * Ngày theo giờ Việt Nam, tuần bắt đầu thứ Hai; kỳ không có giao dịch vẫn hiện 0.
 */
import { Router } from 'express';
import { z } from 'zod';
import { withAdmin, type Db } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';

export const bankUsageRouter = Router();
bankUsageRouter.use(requireAdmin('super_admin'));

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD');
const rangeSchema = z.object({ from: isoDay, to: isoDay, group: z.enum(['day', 'week', 'month']).default('day') });
/** Số ngày tối đa mỗi lần xem theo từng kiểu gộp. */
const MAX_DAYS = { day: 366, week: 3 * 366, month: 5 * 366 } as const;

type Range = z.infer<typeof rangeSchema>;

function checkRange(r: Range): void {
  if (r.from > r.to) throw new HttpError(400, 'Khoảng ngày không hợp lệ');
  if (Date.parse(r.to) - Date.parse(r.from) > MAX_DAYS[r.group] * 86_400_000)
    throw new HttpError(400, r.group === 'day' ? 'Xem theo ngày tối đa 1 năm mỗi lần' : 'Khoảng ngày quá dài');
}

/** Khoảng created_at của [from, to] (giờ VN) — $1 = from, $2 = to. */
const IN_RANGE = "e.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AND e.created_at < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'";

export interface UsagePoint {
  /** Ngày đầu kỳ (YYYY-MM-DD) */
  period: string;
  uses: number;
  amount: number;
}

/** Số lượt + tiền vào từng kỳ, mới trước. $3 = group; `tenantId` null = mọi shop. */
async function series(db: Db, r: Range, tenantId: string | null): Promise<UsagePoint[]> {
  const rows = await db.query<{ period: string; uses: number; amount: string }>(
    `WITH s AS (
       SELECT generate_series(date_trunc($3, $1::date::timestamp), date_trunc($3, $2::date::timestamp), ('1 ' || $3)::interval)::date AS period
     ), e AS (
       SELECT date_trunc($3, e.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS period, count(*)::int AS uses, sum(e.amount)::bigint AS amount
       FROM pos_bank_events e
       WHERE ${IN_RANGE} AND ($4::uuid IS NULL OR e.tenant_id = $4)
       GROUP BY 1
     )
     SELECT s.period::text AS period, COALESCE(e.uses, 0) AS uses, COALESCE(e.amount, 0)::text AS amount
     FROM s LEFT JOIN e USING (period) ORDER BY s.period DESC`,
    [r.from, r.to, r.group, tenantId],
  );
  return rows.rows.map((x) => ({ period: x.period, uses: x.uses, amount: Number(x.amount) }));
}

bankUsageRouter.get(
  '/bank-usage',
  route(async (req, res) => {
    const q = rangeSchema
      .extend({
        search: z.string().trim().max(100).optional(),
        sort: z.enum(['uses', 'amount']).default('uses'),
        limit: z.coerce.number().int().min(1).max(500).default(50),
        offset: offsetParam,
      })
      .parse(req.query);
    checkRange(q);

    const out = await withAdmin(async (db) => {
      const params: unknown[] = [q.from, q.to];
      let where = '';
      if (q.search) {
        const n = params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        where = `WHERE (t.name ILIKE $${n} OR t.code ILIKE $${n} OR t.phone ILIKE $${n})`;
      }
      const filtered = `WITH a AS (
          SELECT e.tenant_id, count(*)::int AS uses, sum(e.amount)::bigint AS amount, max(e.created_at) AS "lastAt"
          FROM pos_bank_events e WHERE ${IN_RANGE} GROUP BY e.tenant_id
        ), f AS (
          SELECT t.id AS "tenantId", t.code, t.name, t.phone, t.status, w.provider AS source,
                 b.mode, COALESCE(b.monthly_fee, 0)::float8 AS "monthlyFee", COALESCE(b.per_use_fee, 0)::float8 AS "perUseFee",
                 a.uses, a.amount, a."lastAt"
          FROM a JOIN tenants t ON t.id = a.tenant_id
          LEFT JOIN tenant_bank_webhooks w ON w.tenant_id = t.id
          LEFT JOIN tenant_bank_billing b ON b.tenant_id = t.id
          ${where}
        )`;
      const sum = (
        await db.query<{ shops: number; uses: string; amount: string }>(
          `${filtered} SELECT count(*)::int AS shops, COALESCE(sum(uses), 0)::text AS uses, COALESCE(sum(amount), 0)::text AS amount FROM f`,
          params,
        )
      ).rows[0]!;
      const n = params.length;
      const order = q.sort === 'amount' ? 'amount DESC, uses DESC' : 'uses DESC, amount DESC';
      const rows = (
        await db.query<{ amount: string } & Record<string, unknown>>(`${filtered} SELECT * FROM f ORDER BY ${order}, name LIMIT $${n + 1} OFFSET $${n + 2}`, [
          ...params,
          q.limit,
          q.offset,
        ])
      ).rows;
      return {
        summary: { shops: sum.shops, uses: Number(sum.uses), amount: Number(sum.amount) },
        series: await series(db, q, null),
        rows: rows.map((r) => ({ ...r, amount: Number(r.amount) })),
      };
    });
    setTotal(res, out.summary.shops);
    res.json(out);
  }),
);

bankUsageRouter.get(
  '/tenants/:id/bank-usage',
  route(async (req, res) => {
    const id = z.uuid('Mã cửa hàng không hợp lệ').parse(req.params['id']);
    const q = rangeSchema.parse(req.query);
    checkRange(q);
    const out = await withAdmin(async (db) => {
      if (!(await db.query('SELECT 1 FROM tenants WHERE id = $1', [id])).rowCount) throw notFound('Không tìm thấy cửa hàng');
      const points = await series(db, q, id);
      // Tháng đã chốt: số lượt / đơn giá / hoá đơn thực tế
      const bills =
        q.group === 'month'
          ? (
              await db.query<{ month: string; mode: string; uses: number; unitPrice: number; invoiceCode: string | null; total: number | null }>(
                `SELECT x.month::text AS month, x.mode, x.uses, x.unit_price::float8 AS "unitPrice", i.code AS "invoiceCode", i.total::float8 AS total
                 FROM bank_addon_bills x LEFT JOIN invoices i ON i.id = x.invoice_id
                 WHERE x.tenant_id = $1 AND x.month BETWEEN date_trunc('month', $2::date::timestamp)::date AND $3::date`,
                [id, q.from, q.to],
              )
            ).rows
          : [];
      const byMonth = new Map(bills.map((b) => [b.month, b]));
      return { points: points.map((p) => ({ ...p, bill: byMonth.get(p.period) ?? null })) };
    });
    res.json(out);
  }),
);
