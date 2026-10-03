import type { SQLInputValue } from 'node:sqlite';
import type { CashEntry, CashEntryType, CashMethod, ID } from '@pos/shared-types';
import type { CashbookQuery, CashbookSummary, CashEntryInput } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, type SyncRow } from '../db/database';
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
}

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
  };
}

export function listCashEntries(query: CashbookQuery = {}): CashEntry[] {
  const where = ['deleted_at IS NULL', 'occurred_at >= ?', 'occurred_at < ?'];
  const params: SQLInputValue[] = [query.from ?? '0000', query.to ?? '9999'];
  if (query.type) {
    if (query.type !== 'income' && query.type !== 'expense') throw new Error('Loại phiếu không hợp lệ');
    where.push('type = ?');
    params.push(query.type);
  }
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT}, type, amount, category, method, note, occurred_at, staff_id FROM cash_entries
       WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC LIMIT 1000`,
    )
    .all(...params) as unknown as CashRow[];
  return rows.map(fromRow);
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
  const entry: CashEntry = {
    ...meta,
    type: input.type,
    amount: input.amount,
    category: category.slice(0, 60),
    method: input.method,
    note: input.note?.trim() || null,
    occurredAt,
    staffId: getCurrentStaffId(),
  };
  getDb()
    .prepare(
      `INSERT INTO cash_entries (id, created_at, updated_at, deleted_at, version, device_id,
        type, amount, category, method, note, occurred_at, staff_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
      entry.type, entry.amount, entry.category, entry.method, entry.note, entry.occurredAt, entry.staffId,
    );
  return entry;
}

export function removeCashEntry(id: ID): void {
  const now = nowIso();
  const res = getDb()
    .prepare(
      `UPDATE cash_entries SET deleted_at = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .run(now, now, getDeviceId(), id);
  if (res.changes === 0) throw new Error('Không tìm thấy phiếu');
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
  const manual = db
    .prepare(
      `SELECT type, method, COALESCE(SUM(amount), 0) AS total FROM cash_entries
       WHERE deleted_at IS NULL AND occurred_at >= ? AND occurred_at < ?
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
  };
}
