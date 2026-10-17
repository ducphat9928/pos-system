import type { Customer, ID } from '@pos/shared-types';
import type { CustomerInput } from '@shared/ipc';
import { memberCodeOf } from '@shared/loyalty';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';

interface CustomerRow extends SyncRow {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
}

const SELECT = `SELECT ${SYNC_SELECT}, name, phone, email, address, note FROM customers`;

function fromRow(r: CustomerRow): Customer {
  return { ...syncMetaFromRow(r), name: r.name, phone: r.phone, email: r.email, address: r.address, note: r.note };
}

/** "0912 345 678" / "+84912345678" → "0912345678" */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length === 11) digits = `0${digits.slice(2)}`;
  return digits || null;
}

export function getCustomer(id: ID): Customer | null {
  const row = getDb().prepare(`${SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as CustomerRow | undefined;
  return row ? fromRow(row) : null;
}

export function searchCustomers(query: string): Customer[] {
  const q = query.trim();
  if (!q) return [];
  const phone = normalizePhone(q);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = getDb()
    .prepare(
      `${SELECT} WHERE deleted_at IS NULL AND (phone = ? OR phone LIKE ? OR name LIKE ? ESCAPE '\\' OR member_code = ?)
       ORDER BY phone = ? DESC, name COLLATE NOCASE LIMIT 20`,
    )
    .all(phone, phone && phone.length >= 3 ? `%${phone}%` : null, like, q.replace(/\s/g, '').toUpperCase(), phone) as unknown as CustomerRow[];
  return rows.map(fromRow);
}

/** Kiểm tên + SĐT (không trùng khách khác). */
function checkInput(input: CustomerInput, exceptId: ID | null): { name: string; phone: string | null } {
  const name = input.name.trim();
  if (!name) throw new Error('Tên khách hàng không được để trống');
  const phone = normalizePhone(input.phone);
  if (phone && !/^0\d{9,10}$/.test(phone)) throw new Error('Số điện thoại không hợp lệ');
  if (phone) {
    const dup = getDb().prepare('SELECT name FROM customers WHERE phone = ? AND deleted_at IS NULL AND id IS NOT ?').get(phone, exceptId) as
      | { name: string }
      | undefined;
    if (dup) throw new Error(`SĐT ${phone} đã thuộc khách "${dup.name}"`);
  }
  return { name, phone };
}

export function createCustomer(input: CustomerInput): Customer {
  const { name, phone } = checkInput(input, null);
  const meta = newSyncMeta();
  const c: Customer = {
    ...meta,
    name,
    phone,
    email: input.email?.trim() || null,
    address: input.address?.trim() || null,
    note: input.note?.trim() || null,
  };
  getDb()
    .prepare(
      `INSERT INTO customers (id, created_at, updated_at, deleted_at, version, device_id, name, phone, email, address, note, member_code)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, c.name, c.phone, c.email, c.address, c.note, memberCodeOf(meta.id));
  return c;
}

export function updateCustomer(id: ID, input: CustomerInput): Customer {
  return transaction(() => {
    if (!getCustomer(id)) throw new Error('Không tìm thấy khách hàng');
    const { name, phone } = checkInput(input, id);
    getDb()
      .prepare(
        `UPDATE customers SET name = ?, phone = ?, email = ?, address = ?, note = ?,
           updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ?`,
      )
      .run(name, phone, input.email?.trim() || null, input.address?.trim() || null, input.note?.trim() || null, nowIso(), getDeviceId(), id);
    return getCustomer(id)!;
  });
}
