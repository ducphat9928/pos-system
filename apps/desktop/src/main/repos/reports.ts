/**
 * Báo cáo doanh thu / lãi gộp trên máy POS (bước R) — đọc SQLite tại máy, gồm cả đơn máy khác đã đồng bộ về.
 * - Chỉ tính đơn đã thanh toán; ngày theo giờ máy (date(created_at, 'localtime')).
 * - Giá vốn = phiếu kho bán của đơn (stock_movements type 'sale', ref_id = order) × unit_cost lúc bán.
 * - Lãi gộp = doanh thu (đã trừ giảm giá đơn) − giá vốn.
 * - Trả hàng (bước T) tính vào ngày trả: doanh thu − tiền hoàn, giá vốn − giá vốn hàng nhập lại kho.
 */
import type { DayReport, SalesReport } from '@shared/ipc';
import { getDb } from '../db/database';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DAY = "date(o.created_at, 'localtime')";
const PAID = `o.deleted_at IS NULL AND o.status = 'paid'`;
/** Tiền hoàn + giá vốn hàng nhập lại của các phiếu trả theo ngày trả (giờ máy). */
const RETURNS_BY_DAY = `SELECT date(r.created_at, 'localtime') AS day, SUM(r.refund_amount) AS refunds,
    SUM(COALESCE((SELECT SUM(m.qty_change * m.unit_cost) FROM stock_movements m WHERE m.ref_id = r.id AND m.type = 'return' AND m.deleted_at IS NULL), 0)) AS restockCost
  FROM order_returns r WHERE r.deleted_at IS NULL AND date(r.created_at, 'localtime') BETWEEN ? AND ? GROUP BY day`;

/** Giá vốn của một đơn (o). */
const ORDER_COST = `COALESCE((SELECT SUM(-m.qty_change * m.unit_cost) FROM stock_movements m
  WHERE m.ref_id = o.id AND m.type = 'sale' AND m.deleted_at IS NULL), 0)`;

function checkDay(d: string, label: string): void {
  if (!DAY_RE.test(d) || Number.isNaN(Date.parse(d))) throw new Error(`${label} không hợp lệ`);
}

export function salesReport(from: string, to: string): SalesReport {
  checkDay(from, 'Từ ngày');
  checkDay(to, 'Đến ngày');
  if (from > to) throw new Error('Khoảng ngày không hợp lệ');
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new Error('Xem tối đa 1 năm mỗi lần');
  const db = getDb();
  const range = `${PAID} AND ${LOCAL_DAY} BETWEEN ? AND ?`;

  const days = db
    .prepare(
      `SELECT ${LOCAL_DAY} AS day, COUNT(*) AS orders, SUM(o.total) AS revenue, SUM(${ORDER_COST}) AS cost
       FROM orders o WHERE ${range} GROUP BY day ORDER BY day`,
    )
    .all(from, to) as { day: string; orders: number; revenue: number; cost: number }[];

  const topProducts = db
    .prepare(
      `SELECT i.product_name AS name, SUM(i.qty) AS qty, SUM(i.line_total) AS revenue
       FROM order_items i JOIN orders o ON o.id = i.order_id
       WHERE i.deleted_at IS NULL AND ${range} GROUP BY i.product_id, i.product_name ORDER BY revenue DESC LIMIT 10`,
    )
    .all(from, to) as { name: string; qty: number; revenue: number }[];

  const methods = db
    .prepare(
      `SELECT p.method, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE p.deleted_at IS NULL AND p.status = 'confirmed' AND ${range} GROUP BY p.method ORDER BY amount DESC`,
    )
    .all(from, to) as { method: string; amount: number }[];

  const returns = db.prepare(RETURNS_BY_DAY).all(from, to) as { day: string; refunds: number; restockCost: number }[];
  // Gộp ngày bán và ngày trả (có ngày chỉ có trả hàng)
  const byDay = new Map<string, { day: string; orders: number; revenue: number; refunds: number; cost: number; profit: number }>();
  for (const d of days) byDay.set(d.day, { day: d.day, orders: d.orders, revenue: d.revenue, refunds: 0, cost: d.cost, profit: 0 });
  for (const r of returns) {
    const d = byDay.get(r.day) ?? { day: r.day, orders: 0, revenue: 0, refunds: 0, cost: 0, profit: 0 };
    d.revenue -= r.refunds;
    d.refunds += r.refunds;
    d.cost -= r.restockCost;
    byDay.set(r.day, d);
  }
  const merged = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ ...d, profit: d.revenue - d.cost }));
  const sum = (k: 'orders' | 'revenue' | 'refunds' | 'cost') => merged.reduce((s, d) => s + d[k], 0);
  const revenue = sum('revenue');
  const cost = sum('cost');
  return {
    from,
    to,
    orders: sum('orders'),
    revenue,
    refunds: sum('refunds'),
    cost,
    profit: revenue - cost,
    days: merged,
    topProducts: topProducts.map((p) => ({ ...p })),
    methods: methods.map((m) => ({ ...m })),
  };
}

export function dayReport(date: string): DayReport {
  checkDay(date, 'Ngày');
  const db = getDb();
  const day = `${PAID} AND ${LOCAL_DAY} = ?`;

  // Mặt hàng: doanh thu theo dòng (trước giảm giá cả đơn), giá vốn theo phiếu kho của đúng sản phẩm trong các đơn đó
  const items = db
    .prepare(
      `SELECT i.product_id AS productId, i.product_name AS name, SUM(i.qty) AS qty, SUM(i.line_total) AS revenue,
              COALESCE((SELECT SUM(-m.qty_change * m.unit_cost) FROM stock_movements m JOIN orders o2 ON o2.id = m.ref_id
                        WHERE m.type = 'sale' AND m.deleted_at IS NULL AND m.product_id = i.product_id
                          AND o2.deleted_at IS NULL AND o2.status = 'paid' AND date(o2.created_at, 'localtime') = ?), 0) AS cost
       FROM order_items i JOIN orders o ON o.id = i.order_id
       WHERE i.deleted_at IS NULL AND ${day}
       GROUP BY i.product_id, i.product_name ORDER BY revenue DESC, name`,
    )
    .all(date, date) as { productId: string; name: string; qty: number; revenue: number; cost: number }[];

  const orders = db
    .prepare(
      `SELECT o.id, o.code, o.created_at AS createdAt, o.total, ${ORDER_COST} AS cost,
              (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL) AS itemCount,
              (SELECT p.method FROM payments p WHERE p.order_id = o.id AND p.deleted_at IS NULL ORDER BY p.created_at LIMIT 1) AS method,
              c.name AS customerName
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE ${day} ORDER BY o.created_at`,
    )
    .all(date) as { id: string; code: string; createdAt: string; total: number; cost: number; itemCount: number; method: string | null; customerName: string | null }[];

  const ret = db.prepare(RETURNS_BY_DAY).get(date, date) as { refunds: number; restockCost: number } | undefined;
  const refunds = ret?.refunds ?? 0;
  const revenue = orders.reduce((s, o) => s + o.total, 0) - refunds;
  const cost = orders.reduce((s, o) => s + o.cost, 0) - (ret?.restockCost ?? 0);
  return {
    date,
    orderCount: orders.length,
    revenue,
    refunds,
    cost,
    profit: revenue - cost,
    items: items.map((i) => ({ ...i, profit: i.revenue - i.cost })),
    orders: orders.map((o) => ({ ...o })),
  };
}
