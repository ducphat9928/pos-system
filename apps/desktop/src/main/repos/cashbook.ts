import type { SQLInputValue } from 'node:sqlite';
import type { CashEntry, CashEntryStatus, CashEntryType, CashMethod, ID } from '@pos/shared-types';
import type { CashbookQuery, CashbookSummary, CashEntryInput } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, type SyncRow } from '../db/database';
import { currentUser } from '../license';
import { getCurrentStaffId } from './staff';

const MAX_AMOUNT = 10_000_000_000; // 10 tỷ — chặn gõ nhầm thêm số 0

interface CashRow extends SyncRow {
  type: CashEntryType;
  amount: number;
  category: string;
  method: CashMethod;
  note: string | null;
  occurred_at: string;
  staff_id: string;
  status: CashEntryStatus;
  requested_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

const COLS = 'type, amount, category, method, note, occurred_at, staff_id, status, requested_by, reviewed_by, reviewed_at, review_note';

function fromRow(r: CashRow): CashEntry {
  return {
    ...syncMetaFromRow(r),
    type: r.type,
    amount: r.amount,
    category: r.category,
    method: r.method,
    note: r.note,
    occurredAt: r.occurred_at,
    staffId: r.staff_id,
    status: r.status,
    requestedBy: r.requested_by,
    reviewedBy: r.reviewed_by,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note,
  };
}

/** Thu ngân đang đăng nhập máy này (máy kích hoạt bằng mã / chủ shop đăng nhập = không phải thu ngân). */
function isCashier(): boolean {
  return currentUser()?.role === 'cashier';
}

export function listCashEntries(query: CashbookQuery = {}): CashEntry[] {
  const where = ['deleted_at IS NULL', 'occurred_at >= ?', 'occurred_at < ?'];
  const params: SQLInputValue[] = [query.from ?? '0000', query.to ?? '9999'];
  if (query.type) {
    if (query.type !== 'income' && query.type !== 'expense') throw new Error('Loại phiếu không hợp lệ');
    where.push('type = ?');
    params.push(query.type);
  }
  if (query.status) {
    if (!['approved', 'pending', 'rejected'].includes(query.status)) throw new Error('Trạng thái không hợp lệ');
    where.push('status = ?');
    params.push(query.status);
  }
  const rows = getDb()
    .prepare(`SELECT ${SYNC_SELECT}, ${COLS} FROM cash_entries WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC LIMIT 1000`)
    .all(...params) as unknown as CashRow[];
  return rows.map(fromRow);
}

/** Phiếu đang chờ duyệt (mọi ngày) — để chủ shop không bỏ sót phiếu ngoài kỳ đang xem. */
export function countPendingCashEntries(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM cash_entries WHERE deleted_at IS NULL AND status = 'pending'").get() as { n: number }).n;
}

export function createCashEntry(input: CashEntryInput): CashEntry {
  if (input.type !== 'income' && input.type !== 'expense') throw new Error('Loại phiếu không hợp lệ');
  if (input.method !== 'cash' && input.method !== 'bank') throw new Error('Hình thức không hợp lệ');
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Số tiền phải lớn hơn 0');
  if (input.amount > MAX_AMOUNT) throw new Error('Số tiền quá lớn, kiểm tra lại');
  const category = input.category.trim();
  if (!category) throw new Error('Chọn hoặc nhập khoản mục');

  let occurredAt = nowIso();
  if (input.occurredAt) {
    const d = new Date(input.occurredAt);
    if (Number.isNaN(d.getTime())) throw new Error('Ngày không hợp lệ');
    if (d.getTime() > Date.now() + 60_000) throw new Error('Không ghi phiếu cho ngày trong tương lai');
    occurredAt = d.toISOString();
  }

  const meta = newSyncMeta();
  const user = currentUser();
  const entry: CashEntry = {
    ...meta,
    type: input.type,
    amount: input.amount,
    category: category.slice(0, 60),
    method: input.method,
    note: input.note?.trim() || null,
    occurredAt,
    staffId: getCurrentStaffId(),
    // Thu ngân lập → chờ chủ shop duyệt (chủ shop duyệt ở cổng web hoặc máy chủ shop đăng nhập)
    status: user?.role === 'cashier' ? 'pending' : 'approved',
    requestedBy: user?.name ?? null,
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
  };
  getDb()
    .prepare(
      `INSERT INTO cash_entries (id, created_at, updated_at, deleted_at, version, device_id, ${COLS})
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
    )
    .run(
      meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
      entry.type, entry.amount, entry.category, entry.method, entry.note, entry.occurredAt, entry.staffId, entry.status, entry.requestedBy,
    );
  return entry;
}

/** Chủ shop duyệt / từ chối phiếu thu ngân lập. Thu ngân không tự duyệt được. */
export function reviewCashEntry(id: ID, approve: boolean, note?: string | null): CashEntry {
  if (isCashier()) throw new Error('Chỉ chủ cửa hàng được duyệt phiếu thu chi');
  const reviewNote = note?.trim().slice(0, 200) || null;
  if (!approve && !reviewNote) throw new Error('Nhập lý do từ chối để thu ngân biết');
  const now = nowIso();
  const res = getDb()
    .prepare(
      `UPDATE cash_entries SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?,
         updated_at = ?, version = version + 1, device_id = ?, dirty = 1
       WHERE id = ? AND deleted_at IS NULL AND status = 'pending'`,
    )
    .run(approve ? 'approved' : 'rejected', currentUser()?.name ?? 'Chủ cửa hàng', now, reviewNote, now, getDeviceId(), id);
  if (res.changes === 0) throw new Error('Phiếu không còn chờ duyệt (đã được duyệt / từ chối ở máy khác?)');
  const row = getDb().prepare(`SELECT ${SYNC_SELECT}, ${COLS} FROM cash_entries WHERE id = ?`).get(id) as unknown as CashRow;
  return fromRow(row);
}

export function removeCashEntry(id: ID): void {
  const now = nowIso();
  // Thu ngân chỉ huỷ được phiếu chưa duyệt — phiếu đã vào sổ do chủ shop xoá.
  const res = getDb()
    .prepare(
      `UPDATE cash_entries SET deleted_at = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
       WHERE id = ? AND deleted_at IS NULL ${isCashier() ? "AND status <> 'approved'" : ''}`,
    )
    .run(now, now, getDeviceId(), id);
  if (res.changes === 0) throw new Error(isCashier() ? 'Phiếu đã được duyệt — nhờ chủ cửa hàng xoá' : 'Không tìm thấy phiếu');
}

export function cashbookSummary(from = '0000', to = '9999'): CashbookSummary {
  const db = getDb();
  // Tiền bán hàng = các khoản thanh toán đã xác nhận, theo thời điểm nhận tiền.
  const sales = db
    .prepare(
      `SELECT method, COALESCE(SUM(amount), 0) AS total FROM payments
       WHERE deleted_at IS NULL AND status = 'confirmed' AND confirmed_at >= ? AND confirmed_at < ?
       GROUP BY method`,
    )
    .all(from, to) as { method: string; total: number }[];
  // Chỉ phiếu đã duyệt; phiếu chờ duyệt / bị từ chối không tính vào sổ
  const manual = db
    .prepare(
      `SELECT type, method, COALESCE(SUM(amount), 0) AS total FROM cash_entries
       WHERE deleted_at IS NULL AND status = 'approved' AND occurred_at >= ? AND occurred_at < ?
       GROUP BY type, method`,
    )
    .all(from, to) as { type: CashEntryType; method: CashMethod; total: number }[];

  const salesCash = sales.filter((s) => s.method === 'cash').reduce((n, s) => n + s.total, 0);
  const salesTransfer = sales.filter((s) => s.method !== 'cash').reduce((n, s) => n + s.total, 0);
  const sum = (type: CashEntryType, method?: CashMethod) =>
    manual.filter((m) => m.type === type && (!method || m.method === method)).reduce((n, m) => n + m.total, 0);

  const otherIncome = sum('income');
  const expense = sum('expense');
  return {
    salesCash,
    salesTransfer,
    otherIncome,
    expense,
    net: salesCash + salesTransfer + otherIncome - expense,
    cashNet: salesCash + sum('income', 'cash') - sum('expense', 'cash'),
    pending: countPendingCashEntries(),
  };
}
