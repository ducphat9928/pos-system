/**
 * Báo cáo doanh thu / lãi gộp trên máy POS (bước R) — đọc SQLite tại máy, gồm cả đơn máy khác đã đồng bộ về.
 * - Chỉ tính đơn đã thanh toán; ngày / giờ theo giờ máy (created_at, 'localtime').
 * - Giá vốn = phiếu kho bán của đơn (stock_movements type 'sale', ref_id = order) × unit_cost lúc bán.
 * - Lãi gộp = doanh thu (đã trừ giảm giá đơn) − giá vốn.
 * - Trả hàng (bước T) tính vào ngày trả: doanh thu − tiền hoàn, giá vốn − giá vốn hàng nhập lại kho.
 * Bộ lọc (ReportFilter):
 * - Khung giờ [hourFrom, hourTo) theo giờ tạo đơn / giờ trả hàng; hourFrom > hourTo = qua đêm (vd 22h → 2h).
 * - Theo món / danh mục: tính theo dòng hàng — doanh thu = thành tiền dòng (chưa chia giảm giá cả đơn),
 *   giá vốn = phiếu kho của đúng món đó, trả hàng = tiền hoàn của dòng trả món đó.
 */
import type { ID } from '@pos/shared-types';
import type { DayReport, ReportFilter, SalesReport } from '@shared/ipc';
import { getDb } from '../db/database';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DAY = "date(o.created_at, 'localtime')";
const PAID = `o.deleted_at IS NULL AND o.status = 'paid'`;
const hourOf = (col: string) => `CAST(strftime('%H', ${col}, 'localtime') AS INTEGER)`;

type Cond = { sql: string; params: (string | number)[] };
const TRUE: Cond = { sql: '1', params: [] };
type Filter = { hourFrom: number; hourTo: number; productId: ID | null; categoryId: ID | null };

function checkDay(d: string, label: string): void {
  if (!DAY_RE.test(d) || Number.isNaN(Date.parse(d))) throw new Error(`${label} không hợp lệ`);
}

/** Chuẩn hoá bộ lọc; khung giờ mặc định cả ngày; chọn món thì bỏ lọc danh mục. */
function cleanFilter(f: ReportFilter | undefined): Filter {
  const hourFrom = f?.hourFrom ?? 0;
  const hourTo = f?.hourTo ?? 24;
  if (!Number.isInteger(hourFrom) || !Number.isInteger(hourTo) || hourFrom < 0 || hourFrom > 23 || hourTo < 1 || hourTo > 24 || hourFrom === hourTo) {
    throw new Error('Khung giờ không hợp lệ');
  }
  return { hourFrom, hourTo, productId: f?.productId || null, categoryId: f?.productId ? null : f?.categoryId || null };
}

/** Điều kiện khung giờ trên một cột thời gian. */
function hourCond(f: Filter, col: string): Cond {
  if (f.hourFrom === 0 && f.hourTo === 24) return TRUE;
  const h = hourOf(col);
  return f.hourFrom < f.hourTo
    ? { sql: `(${h} >= ? AND ${h} < ?)`, params: [f.hourFrom, f.hourTo] }
    : { sql: `(${h} >= ? OR ${h} < ?)`, params: [f.hourFrom, f.hourTo] };
}

/** Điều kiện món / danh mục trên cột product_id. */
function itemCond(f: Filter, col: string): Cond {
  if (f.productId) return { sql: `${col} = ?`, params: [f.productId] };
  if (f.categoryId) return { sql: `${col} IN (SELECT id FROM products WHERE category_id = ?)`, params: [f.categoryId] };
  return TRUE;
}

const and = (...c: Cond[]): Cond => ({ sql: c.map((x) => x.sql).join(' AND '), params: c.flatMap((x) => x.params) });

function all<T>(sql: string, params: (string | number)[]): T[] {
  return getDb().prepare(sql).all(...params) as unknown as T[];
}

/** Cộng dồn theo khoá (ngày / món). */
function sumBy<T extends Record<string, unknown>>(rows: T[], key: keyof T, val: keyof T): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(String(r[key]), (m.get(String(r[key])) ?? 0) + Number(r[val] ?? 0));
  return m;
}

export function salesReport(from: string, to: string, filter?: ReportFilter): SalesReport {
  checkDay(from, 'Từ ngày');
  checkDay(to, 'Đến ngày');
  if (from > to) throw new Error('Khoảng ngày không hợp lệ');
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new Error('Xem tối đa 1 năm mỗi lần');
  const f = cleanFilter(filter);
  const byItem = !!(f.productId || f.categoryId);

  const range: Cond = { sql: `${PAID} AND ${LOCAL_DAY} BETWEEN ? AND ?`, params: [from, to] };
  const orders = and(range, hourCond(f, 'o.created_at'));
  const lines = and(orders, { sql: 'i.deleted_at IS NULL', params: [] }, itemCond(f, 'i.product_id'));
  const sales = and(orders, { sql: "m.type = 'sale' AND m.deleted_at IS NULL", params: [] }, itemCond(f, 'm.product_id'));
  const returns = and({ sql: `r.deleted_at IS NULL AND date(r.created_at, 'localtime') BETWEEN ? AND ?`, params: [from, to] }, hourCond(f, 'r.created_at'));

  // Doanh thu + số đơn theo ngày: cả đơn (đã trừ giảm giá đơn), hoặc theo dòng của món / danh mục
  const days = byItem
    ? all<{ day: string; orders: number; revenue: number }>(
        `SELECT ${LOCAL_DAY} AS day, COUNT(DISTINCT o.id) AS orders, SUM(i.line_total) AS revenue
         FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${lines.sql} GROUP BY day`,
        lines.params,
      )
    : all<{ day: string; orders: number; revenue: number }>(`SELECT ${LOCAL_DAY} AS day, COUNT(*) AS orders, SUM(o.total) AS revenue FROM orders o WHERE ${orders.sql} GROUP BY day`, orders.params);
  const costByDay = sumBy(
    all<{ day: string; cost: number }>(
      `SELECT ${LOCAL_DAY} AS day, SUM(-m.qty_change * m.unit_cost) AS cost FROM stock_movements m JOIN orders o ON o.id = m.ref_id WHERE ${sales.sql} GROUP BY day`,
      sales.params,
    ),
    'day',
    'cost',
  );

  // Trả hàng theo ngày trả: tiền hoàn + giá vốn hàng nhập lại (theo món thì chỉ dòng trả của món đó)
  const itemReturns = and(returns, { sql: 'ri.deleted_at IS NULL', params: [] }, itemCond(f, 'ri.product_id'));
  const refundRows = byItem
    ? all<{ day: string; refunds: number }>(
        `SELECT date(r.created_at, 'localtime') AS day, SUM(ri.refund_amount) AS refunds
         FROM order_return_items ri JOIN order_returns r ON r.id = ri.return_id WHERE ${itemReturns.sql} GROUP BY day`,
        itemReturns.params,
      )
    : all<{ day: string; refunds: number }>(`SELECT date(r.created_at, 'localtime') AS day, SUM(r.refund_amount) AS refunds FROM order_returns r WHERE ${returns.sql} GROUP BY day`, returns.params);
  const restock = and(returns, { sql: "m.type = 'return' AND m.deleted_at IS NULL", params: [] }, itemCond(f, 'm.product_id'));
  const restockByDay = sumBy(
    all<{ day: string; cost: number }>(
      `SELECT date(r.created_at, 'localtime') AS day, SUM(m.qty_change * m.unit_cost) AS cost FROM stock_movements m JOIN order_returns r ON r.id = m.ref_id WHERE ${restock.sql} GROUP BY day`,
      restock.params,
    ),
    'day',
    'cost',
  );

  // Gộp ngày bán và ngày trả (có ngày chỉ có trả hàng)
  const byDay = new Map<string, { day: string; orders: number; revenue: number; refunds: number; cost: number; profit: number }>();
  const dayRow = (day: string) => byDay.get(day) ?? { day, orders: 0, revenue: 0, refunds: 0, cost: 0, profit: 0 };
  for (const d of days) byDay.set(d.day, { ...dayRow(d.day), orders: d.orders, revenue: d.revenue });
  for (const [day, cost] of costByDay) byDay.set(day, { ...dayRow(day), cost: dayRow(day).cost + cost });
  for (const r of refundRows) {
    const d = dayRow(r.day);
    byDay.set(r.day, { ...d, revenue: d.revenue - r.refunds, refunds: d.refunds + r.refunds });
  }
  for (const [day, cost] of restockByDay) byDay.set(day, { ...dayRow(day), cost: dayRow(day).cost - cost });
  const merged = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ ...d, profit: d.revenue - d.cost }));
  const sum = (k: 'orders' | 'revenue' | 'refunds' | 'cost') => merged.reduce((s, d) => s + d[k], 0);
  const revenue = sum('revenue');
  const cost = sum('cost');

  // Theo món: SL, doanh thu theo dòng, giá vốn, lãi
  const itemRows = all<{ productId: string; name: string; qty: number; revenue: number }>(
    `SELECT i.product_id AS productId, i.product_name AS name, SUM(i.qty) AS qty, SUM(i.line_total) AS revenue
     FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${lines.sql}
     GROUP BY i.product_id, i.product_name ORDER BY revenue DESC, name LIMIT 500`,
    lines.params,
  );
  const costByProduct = sumBy(
    all<{ productId: string; cost: number }>(
      `SELECT m.product_id AS productId, SUM(-m.qty_change * m.unit_cost) AS cost FROM stock_movements m JOIN orders o ON o.id = m.ref_id
       WHERE ${sales.sql} GROUP BY m.product_id`,
      sales.params,
    ),
    'productId',
    'cost',
  );
  // Món đổi tên giữa kỳ → nhiều dòng cùng productId: giá vốn chỉ gán cho dòng đầu
  const costed = new Set<string>();
  const items = itemRows.map((i) => {
    const c = costed.has(i.productId) ? 0 : (costByProduct.get(i.productId) ?? 0);
    costed.add(i.productId);
    return { ...i, cost: c, profit: i.revenue - c };
  });

  // Theo giờ trong ngày (giờ cao điểm)
  const hours = byItem
    ? all<{ hour: number; orders: number; revenue: number; qty: number }>(
        `SELECT ${hourOf('o.created_at')} AS hour, COUNT(DISTINCT o.id) AS orders, SUM(i.line_total) AS revenue, SUM(i.qty) AS qty
         FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${lines.sql} GROUP BY hour ORDER BY hour`,
        lines.params,
      )
    : all<{ hour: number; orders: number; revenue: number; qty: number }>(
        `SELECT ${hourOf('o.created_at')} AS hour, COUNT(*) AS orders, SUM(o.total) AS revenue,
           SUM((SELECT COALESCE(SUM(qty), 0) FROM order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL)) AS qty
         FROM orders o WHERE ${orders.sql} GROUP BY hour ORDER BY hour`,
        orders.params,
      );

  // Thanh toán: chỉ có nghĩa khi xem cả đơn
  const methods = byItem
    ? []
    : all<{ method: string; amount: number }>(
        `SELECT p.method, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.deleted_at IS NULL AND p.status = 'confirmed' AND ${orders.sql} GROUP BY p.method ORDER BY amount DESC`,
        orders.params,
      );

  return {
    from,
    to,
    filter: { ...f },
    orders: sum('orders'),
    revenue,
    refunds: sum('refunds'),
    cost,
    profit: revenue - cost,
    qty: items.reduce((s, i) => s + i.qty, 0),
    days: merged,
    hours: hours.map((h) => ({ ...h })),
    items,
    topProducts: items.slice(0, 10).map(({ name, qty, revenue: rev }) => ({ name, qty, revenue: rev })),
    methods: methods.map((m) => ({ ...m })),
  };
}

export function dayReport(date: string, filter?: ReportFilter): DayReport {
  checkDay(date, 'Ngày');
  const r = salesReport(date, date, filter);
  const f = cleanFilter(filter);
  // Đơn trong ngày (theo khung giờ); lọc món thì chỉ đơn có món đó
  const items = itemCond(f, 'i.product_id');
  const where = and(
    { sql: `${PAID} AND ${LOCAL_DAY} = ?`, params: [date] },
    hourCond(f, 'o.created_at'),
    items === TRUE ? TRUE : { sql: `EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL AND ${items.sql})`, params: items.params },
  );
  const orders = all<{ id: string; code: string; createdAt: string; total: number; cost: number; itemCount: number; method: string | null; customerName: string | null }>(
    `SELECT o.id, o.code, o.created_at AS createdAt, o.total,
            COALESCE((SELECT SUM(-m.qty_change * m.unit_cost) FROM stock_movements m WHERE m.ref_id = o.id AND m.type = 'sale' AND m.deleted_at IS NULL), 0) AS cost,
            (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL) AS itemCount,
            (SELECT p.method FROM payments p WHERE p.order_id = o.id AND p.deleted_at IS NULL ORDER BY p.created_at LIMIT 1) AS method,
            c.name AS customerName
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
     WHERE ${where.sql} ORDER BY o.created_at`,
    where.params,
  );
  return {
    date,
    orderCount: orders.length,
    revenue: r.revenue,
    refunds: r.refunds,
    cost: r.cost,
    profit: r.profit,
    items: r.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, revenue: i.revenue, cost: i.cost, profit: i.profit })),
    orders: orders.map((o) => ({ ...o })),
  };
}
