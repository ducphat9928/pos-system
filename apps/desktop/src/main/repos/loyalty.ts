/**
 * Khách hàng thân thiết: tích điểm, đổi điểm, hạng thẻ, thẻ thành viên điện tử.
 * - Sổ điểm loyalty_points: mỗi lần cộng / trừ một dòng (points > 0 = cộng). Điểm hiện có = tổng các dòng,
 *   nên nhiều máy cùng ghi rồi đồng bộ vẫn đúng (giống tồn kho = tổng stock_movements).
 *   earn   — đơn đã thanh toán có gắn khách: floor(tổng đơn / earnAmount) điểm, một lần mỗi đơn.
 *   redeem — đổi điểm trừ tiền ngay lúc tạo đơn (amount = số tiền đã trừ, đã cộng vào orders.discount).
 *   cancel — huỷ đơn chờ thanh toán → hoàn điểm đã đổi.
 *   return — trả hàng → thu lại điểm đã cộng theo tỉ lệ tiền hoàn (không trừ quá số điểm đang có).
 *   adjust — chủ shop cộng / trừ tay, có lý do.
 * - Hạng thẻ theo tổng chi tiêu (đơn đã thanh toán − tiền hoàn); ưu đãi % của hạng trừ ở màn thanh toán (shared/loyalty.ts).
 * - Mã thẻ TV + 10 số tính từ id khách: không cần sinh / đồng bộ riêng, cột customers.member_code chỉ để tìm nhanh.
 */
import type { Customer, ID } from '@pos/shared-types';
import { loyaltyQuote, memberCodeOf, pointsFor, tierOf, type MemberQuery, type MemberSummary, type OrderLoyalty, type PointEntry, type PointEntryType } from '@shared/loyalty';
import { getDb, newSyncMeta, SYNC_SELECT } from '../db/database';
import { currentUser } from '../license';
import { getCustomer } from './customers';
import { getSettings } from './settings';
import { getCurrentStaffId } from './staff';

export const loyaltySettings = () => getSettings().loyalty;

/** Khách tạo trước bản này / kéo về từ máy bản cũ chưa có mã thẻ → điền (không đánh dirty: máy nào cũng tính ra cùng mã). */
export function ensureMemberCodes(): void {
  const db = getDb();
  const rows = db.prepare('SELECT id FROM customers WHERE member_code IS NULL').all() as { id: string }[];
  const set = db.prepare('UPDATE customers SET member_code = ? WHERE id = ?');
  for (const r of rows) set.run(memberCodeOf(r.id), r.id);
}

export function pointBalance(customerId: ID): number {
  return (
    getDb().prepare('SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_points WHERE customer_id = ? AND deleted_at IS NULL').get(customerId) as {
      n: number;
    }
  ).n;
}

function insertEntry(customerId: ID, type: PointEntryType, points: number, opts: { orderId?: ID | null; amount?: number; note?: string | null } = {}): void {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO loyalty_points (id, created_at, updated_at, deleted_at, version, device_id, customer_id, order_id, type, points, amount, note, staff_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, customerId, opts.orderId ?? null, type, points, opts.amount ?? 0, opts.note ?? null, getCurrentStaffId());
}

/** Tổng điểm theo loại của một đơn. */
function orderPoints(orderId: ID, type: PointEntryType): { points: number; amount: number } {
  return getDb()
    .prepare('SELECT COALESCE(SUM(points), 0) AS points, COALESCE(SUM(amount), 0) AS amount FROM loyalty_points WHERE order_id = ? AND type = ? AND deleted_at IS NULL')
    .get(orderId, type) as { points: number; amount: number };
}

// ---------- Thanh toán ----------

/**
 * Kiểm số điểm khách muốn đổi (chưa ghi gì). payable = tạm tính − giảm giá (đã gồm ưu đãi hạng).
 * Trả về số điểm + số tiền trừ; 0 điểm → {0, 0}.
 */
export function prepareRedeem(customerId: ID | null, points: number | undefined, payable: number): { points: number; amount: number } {
  if (!points) return { points: 0, amount: 0 };
  if (!Number.isInteger(points) || points < 0) throw new Error('Số điểm đổi không hợp lệ');
  const s = loyaltySettings();
  if (!s.enabled) throw new Error('Cửa hàng chưa bật tích điểm');
  if (!customerId) throw new Error('Chọn khách hàng để đổi điểm');
  if (points < s.minRedeem) throw new Error(`Đổi tối thiểu ${s.minRedeem} điểm`);
  const balance = pointBalance(customerId);
  if (points > balance) throw new Error(`Khách chỉ có ${balance} điểm`);
  // Ưu đãi hạng đã nằm trong payable → quote không tính lại hạng
  const q = loyaltyQuote(payable, 0, { points: balance, tier: null }, s, points);
  if (points > q.maxPoints) throw new Error(`Đơn này đổi tối đa ${q.maxPoints} điểm (${s.maxRedeemPercent}% số tiền phải trả)`);
  return { points, amount: points * s.pointValue };
}

/** Ghi dòng đổi điểm của đơn vừa tạo. Gọi trong transaction(). */
export function recordRedeem(customerId: ID, orderId: ID, r: { points: number; amount: number }, orderCode: string): void {
  if (r.points > 0) insertEntry(customerId, 'redeem', -r.points, { orderId, amount: r.amount, note: orderCode });
}

/** Đơn vừa chuyển sang đã thanh toán → cộng điểm (một lần mỗi đơn). Trả về số điểm đã cộng. Gọi trong transaction(). */
export function awardPoints(orderId: ID): number {
  const o = getDb().prepare("SELECT code, customer_id, total FROM orders WHERE id = ? AND status = 'paid' AND deleted_at IS NULL").get(orderId) as
    | { code: string; customer_id: string | null; total: number }
    | undefined;
  if (!o?.customer_id) return 0;
  const points = pointsFor(o.total, loyaltySettings());
  if (points <= 0) return 0;
  if (getDb().prepare("SELECT 1 FROM loyalty_points WHERE order_id = ? AND type = 'earn' AND deleted_at IS NULL").get(orderId)) return 0;
  insertEntry(o.customer_id, 'earn', points, { orderId, note: o.code });
  return points;
}

/** Huỷ đơn chờ thanh toán / bàn quay lại phục vụ → hoàn điểm đã đổi (chưa hoàn). Gọi trong transaction(). */
export function refundRedeemed(orderId: ID, note: string): void {
  const used = -orderPoints(orderId, 'redeem').points;
  const back = orderPoints(orderId, 'cancel').points;
  if (used - back <= 0) return;
  const c = getDb().prepare("SELECT customer_id FROM loyalty_points WHERE order_id = ? AND type = 'redeem' AND deleted_at IS NULL LIMIT 1").get(orderId) as {
    customer_id: string;
  };
  insertEntry(c.customer_id, 'cancel', used - back, { orderId, note });
}

/** Trả hàng → thu lại điểm đã cộng theo tỉ lệ tiền hoàn / tổng đơn, không trừ quá số điểm khách đang có. Gọi trong transaction(). */
export function revokeForReturn(orderId: ID, refund: number, note: string): number {
  if (refund <= 0) return 0;
  const o = getDb().prepare('SELECT total FROM orders WHERE id = ?').get(orderId) as { total: number } | undefined;
  const earn = getDb().prepare("SELECT customer_id, points FROM loyalty_points WHERE order_id = ? AND type = 'earn' AND deleted_at IS NULL LIMIT 1").get(orderId) as
    | { customer_id: string; points: number }
    | undefined;
  if (!o || o.total <= 0 || !earn) return 0;
  const taken = -orderPoints(orderId, 'return').points;
  const want = Math.min(earn.points - taken, Math.round((earn.points * refund) / o.total));
  const points = Math.min(want, Math.max(0, pointBalance(earn.customer_id)));
  if (points <= 0) return 0;
  insertEntry(earn.customer_id, 'return', -points, { orderId, note });
  return points;
}

/** Điểm của đơn để hiện ở hoá đơn / màn thành công. */
export function orderLoyalty(orderId: ID, customerId: ID | null): OrderLoyalty | null {
  if (!customerId) return null;
  const earned = orderPoints(orderId, 'earn').points;
  const redeem = orderPoints(orderId, 'redeem');
  if (!loyaltySettings().enabled && !earned && !redeem.points) return null;
  return { earned, redeemed: -redeem.points || 0, redeemAmount: redeem.amount, balance: pointBalance(customerId) };
}

// ---------- Khách hàng thân thiết ----------

const STATS = `
  COALESCE((SELECT SUM(lp.points) FROM loyalty_points lp WHERE lp.customer_id = c.id AND lp.deleted_at IS NULL), 0) AS points,
  COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.deleted_at IS NULL), 0)
    - COALESCE((SELECT SUM(r.refund_amount) FROM order_returns r JOIN orders o ON o.id = r.order_id
                WHERE o.customer_id = c.id AND r.deleted_at IS NULL), 0) AS spent,
  (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.deleted_at IS NULL) AS order_count,
  (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.deleted_at IS NULL) AS last_at`;

interface StatRow {
  id: string;
  points: number;
  spent: number;
  order_count: number;
  last_at: string | null;
}

function summaryOf(r: StatRow, customer: Customer): MemberSummary {
  const { tier, next } = tierOf(r.spent, loyaltySettings().tiers);
  return {
    customer,
    memberCode: memberCodeOf(customer.id),
    points: r.points,
    totalSpent: r.spent,
    orderCount: r.order_count,
    lastVisitAt: r.last_at,
    tier,
    nextTier: next,
  };
}

const SORT: Record<NonNullable<MemberQuery['sort']>, string> = {
  recent: 'last_at DESC NULLS LAST, c.created_at DESC',
  points: 'points DESC, c.name COLLATE NOCASE',
  spent: 'spent DESC, c.name COLLATE NOCASE',
  name: 'c.name COLLATE NOCASE',
};

export function listMembers(query: MemberQuery = {}): MemberSummary[] {
  ensureMemberCodes();
  const where = ['c.deleted_at IS NULL'];
  const params: (string | number | null)[] = [];
  const q = query.search?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const digits = q.replace(/\D/g, '');
    where.push(`(c.name LIKE ? ESCAPE '\\' OR c.member_code = ? OR (? <> '' AND c.phone LIKE ?))`);
    params.push(like, q.replace(/\s/g, '').toUpperCase(), digits, `%${digits}%`);
  }
  const order = SORT[query.sort ?? 'recent'] ?? SORT.recent;
  params.push(Math.min(Math.max(1, query.limit ?? 200), 1000));
  const rows = getDb()
    .prepare(`SELECT ${SYNC_SELECT.split(', ').map((col) => `c.${col}`).join(', ')}, ${STATS} FROM customers c WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`)
    .all(...params) as unknown as StatRow[];
  return rows.map((r) => summaryOf(r, getCustomer(r.id)!));
}

export function memberSummary(customerId: ID): MemberSummary {
  const customer = getCustomer(customerId);
  if (!customer) throw new Error('Không tìm thấy khách hàng');
  const r = getDb().prepare(`SELECT c.id, ${STATS} FROM customers c WHERE c.id = ?`).get(customerId) as unknown as StatRow;
  return summaryOf(r, customer);
}

/** Quét QR thẻ / gõ mã thẻ (chấp nhận có dấu cách, chữ thường). */
export function findByMemberCode(code: string): Customer | null {
  const c = code.replace(/\s/g, '').toUpperCase();
  if (!/^TV\d{10}$/.test(c)) return null;
  ensureMemberCodes();
  const row = getDb().prepare('SELECT id FROM customers WHERE member_code = ? AND deleted_at IS NULL LIMIT 1').get(c) as { id: string } | undefined;
  return row ? getCustomer(row.id) : null;
}

export function pointHistory(customerId: ID, limit = 300): PointEntry[] {
  const rows = getDb()
    .prepare(
      `SELECT lp.id, lp.created_at AS createdAt, lp.type, lp.points, lp.amount, lp.order_id AS orderId, o.code AS orderCode, lp.note
       FROM loyalty_points lp LEFT JOIN orders o ON o.id = lp.order_id
       WHERE lp.customer_id = ? AND lp.deleted_at IS NULL ORDER BY lp.created_at DESC LIMIT ?`,
    )
    .all(customerId, limit) as unknown as PointEntry[];
  return rows.map((r) => ({ ...r }));
}

/** Chủ shop cộng / trừ điểm tay (tặng điểm sinh nhật, sửa nhầm…). Thu ngân không được. */
export function adjustPoints(customerId: ID, points: number, note: string): MemberSummary {
  if (currentUser()?.role === 'cashier') throw new Error('Chỉ chủ cửa hàng được điều chỉnh điểm');
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000) throw new Error('Số điểm điều chỉnh không hợp lệ');
  const reason = note?.trim();
  if (!reason) throw new Error('Ghi lý do điều chỉnh điểm');
  if (!getCustomer(customerId)) throw new Error('Không tìm thấy khách hàng');
  if (points < 0 && pointBalance(customerId) + points < 0) throw new Error(`Khách chỉ có ${pointBalance(customerId)} điểm`);
  insertEntry(customerId, 'adjust', points, { note: reason.slice(0, 200) });
  return memberSummary(customerId);
}
