import { overlaps, phoneError, RESERVATION_LATE_MINUTES, type ID, type Reservation, type ReservationStatus } from '@pos/shared-types';
import type { ReservationInput, ReservationView } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';
import { createCashEntry } from './cashbook';
import { createCustomer } from './customers';
import { createDraftOrder, getTable, hasOpenOrder } from './tables';
import { getRate, insertSession } from './timing';

/**
 * Đặt chỗ / lịch hẹn (nhà hàng, karaoke, nail, spa…).
 * - Trùng giờ trên cùng bàn / phòng hoặc cùng nhân viên → báo lỗi (chỉ tính lịch đang đặt / khách đã tới).
 * - Tiền cọc ghi một phiếu thu ở sổ thu chi lúc đặt; thanh toán tiền mặt thì trừ cọc (phiếu chi "Trừ tiền cọc"),
 *   huỷ lịch có thể hoàn cọc (phiếu chi "Hoàn tiền cọc"); khách không tới thì giữ cọc.
 * - Khách tới → mở đơn ở bàn đã xếp (gắn khách), phòng tính giờ thì bắt đầu giờ luôn.
 */

const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';
const ACTIVE = "status IN ('booked', 'arrived')";
const MAX_DURATION = 24 * 60;

interface Row extends SyncRow {
  customer_id: string | null;
  customer_name: string;
  phone: string | null;
  table_id: string | null;
  staff_name: string | null;
  service: string | null;
  start_at: string;
  duration_minutes: number;
  party_size: number;
  deposit: number;
  deposit_method: 'cash' | 'bank' | null;
  deposit_settled: number;
  note: string | null;
  status: ReservationStatus;
  order_id: string | null;
  table_name?: string | null;
}

const COLS = `customer_id, customer_name, phone, table_id, staff_name, service, start_at, duration_minutes, party_size,
  deposit, deposit_method, deposit_settled, note, status, order_id`;
const SELECT = `SELECT ${SYNC_SELECT.split(', ')
  .map((c) => `r.${c}`)
  .join(', ')}, ${COLS.split(',')
  .map((c) => `r.${c.trim()}`)
  .join(', ')}, t.name AS table_name FROM reservations r LEFT JOIN dining_tables t ON t.id = r.table_id`;

const fromRow = (r: Row): ReservationView => ({
  ...syncMetaFromRow(r),
  customerId: r.customer_id,
  customerName: r.customer_name,
  phone: r.phone,
  tableId: r.table_id,
  staffName: r.staff_name,
  service: r.service,
  startAt: r.start_at,
  durationMinutes: r.duration_minutes,
  partySize: r.party_size,
  deposit: r.deposit,
  depositMethod: r.deposit_method,
  depositSettled: r.deposit_settled === 1,
  note: r.note,
  status: r.status,
  orderId: r.order_id,
  tableName: r.table_name ?? null,
  late: r.status === 'booked' && Date.now() - Date.parse(r.start_at) > RESERVATION_LATE_MINUTES * 60_000,
});

export function getReservation(id: ID): ReservationView | null {
  const r = getDb().prepare(`${SELECT} WHERE r.id = ? AND r.deleted_at IS NULL`).get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

/** Lịch trong khoảng [from, to) — sắp theo giờ hẹn. */
export function listReservations(from: string, to: string): ReservationView[] {
  return (
    getDb().prepare(`${SELECT} WHERE r.deleted_at IS NULL AND r.start_at >= ? AND r.start_at < ? ORDER BY r.start_at, r.customer_name`).all(from, to) as unknown as Row[]
  ).map(fromRow);
}

/** Lịch đặt sắp tới của từng bàn (chưa tới, trong `withinMinutes` phút tới hoặc đang trễ) — hiện trên sơ đồ bàn. */
export function upcomingByTable(withinMinutes = 120): Map<ID, ReservationView> {
  const now = Date.now();
  const rows = getDb()
    .prepare(`${SELECT} WHERE r.deleted_at IS NULL AND r.status = 'booked' AND r.table_id IS NOT NULL AND r.start_at < ? AND r.start_at > ? ORDER BY r.start_at`)
    .all(new Date(now + withinMinutes * 60_000).toISOString(), new Date(now - 3 * 60 * 60_000).toISOString()) as unknown as Row[];
  const map = new Map<ID, ReservationView>();
  for (const r of rows) if (!map.has(r.table_id!)) map.set(r.table_id!, fromRow(r));
  return map;
}

function clean(input: ReservationInput): ReservationInput {
  const name = input.customerName?.trim() ?? '';
  if (!name) throw new Error('Nhập tên khách');
  if (name.length > 80) throw new Error('Tên khách tối đa 80 ký tự');
  const phone = input.phone?.trim() || null;
  if (phone) {
    const err = phoneError(phone);
    if (err) throw new Error(err);
  }
  if (Number.isNaN(Date.parse(input.startAt))) throw new Error('Chọn ngày giờ hẹn');
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 5 || input.durationMinutes > MAX_DURATION) throw new Error('Thời lượng từ 5 phút đến 24 giờ');
  if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 500) throw new Error('Số người từ 1 đến 500');
  if (!Number.isInteger(input.deposit) || input.deposit < 0 || input.deposit > 1_000_000_000) throw new Error('Tiền cọc không hợp lệ');
  if (input.deposit > 0 && input.depositMethod !== 'cash' && input.depositMethod !== 'bank') throw new Error('Chọn hình thức nhận cọc');
  const text = (v: string | null | undefined, max: number, label: string) => {
    const t = v?.trim() || null;
    if (t && t.length > max) throw new Error(`${label} tối đa ${max} ký tự`);
    return t;
  };
  if (input.tableId && !getTable(input.tableId)) throw new Error('Không tìm thấy bàn');
  return {
    customerName: name,
    phone,
    tableId: input.tableId || null,
    staffName: text(input.staffName, 60, 'Tên nhân viên'),
    service: text(input.service, 120, 'Dịch vụ'),
    startAt: new Date(input.startAt).toISOString(),
    durationMinutes: input.durationMinutes,
    partySize: input.partySize,
    deposit: input.deposit,
    depositMethod: input.deposit > 0 ? input.depositMethod : null,
    note: text(input.note, 300, 'Ghi chú'),
  };
}

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Trùng giờ cùng bàn / cùng nhân viên với lịch khác đang đặt / đã tới. */
function assertNoClash(input: ReservationInput, exceptId: ID | null): void {
  const from = new Date(Date.parse(input.startAt) - MAX_DURATION * 60_000).toISOString();
  const to = new Date(Date.parse(input.startAt) + input.durationMinutes * 60_000).toISOString();
  const others = getDb()
    .prepare(`${SELECT} WHERE r.deleted_at IS NULL AND r.${ACTIVE} AND r.id IS NOT ? AND r.start_at >= ? AND r.start_at < ?`)
    .all(exceptId, from, to) as unknown as Row[];
  for (const o of others) {
    if (!overlaps(input.startAt, input.durationMinutes, o.start_at, o.duration_minutes)) continue;
    if (input.tableId && o.table_id === input.tableId) {
      throw new Error(`${o.table_name ?? 'Bàn này'} đã có khách ${o.customer_name} đặt lúc ${hhmm(o.start_at)} (${o.duration_minutes} phút)`);
    }
    if (input.staffName && o.staff_name && o.staff_name.toLowerCase() === input.staffName.toLowerCase()) {
      throw new Error(`${o.staff_name} đã có lịch với ${o.customer_name} lúc ${hhmm(o.start_at)} (${o.duration_minutes} phút)`);
    }
  }
}

/** Gắn khách theo SĐT (chưa có thì tạo khách mới để lần sau tìm lại). */
function customerFor(name: string, phone: string | null): ID | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const found = getDb().prepare('SELECT id FROM customers WHERE phone = ? AND deleted_at IS NULL').get(digits.startsWith('84') ? `0${digits.slice(2)}` : digits) as
    | { id: string }
    | undefined;
  if (found) return found.id;
  try {
    return createCustomer({ name, phone }).id;
  } catch {
    return null; // SĐT nước ngoài / dạng lạ: vẫn lưu lịch, chỉ không tạo khách
  }
}

/** id = null → đặt mới. Tiền cọc chỉ ghi được lúc đặt (sau đó muốn đổi thì huỷ lịch, hoàn cọc rồi đặt lại). */
export function saveReservation(id: ID | null, raw: ReservationInput): ReservationView {
  const input = clean(raw);
  return transaction(() => {
    const db = getDb();
    const cur = id ? getReservation(id) : null;
    if (id && !cur) throw new Error('Không tìm thấy lịch đặt');
    if (cur && cur.status !== 'booked') throw new Error('Chỉ sửa được lịch đang đặt');
    if (cur && cur.deposit !== input.deposit) throw new Error('Đã ghi tiền cọc — huỷ lịch (hoàn cọc) rồi đặt lại nếu cần đổi');
    assertNoClash(input, id);
    const customerId = customerFor(input.customerName, input.phone);
    const now = nowIso();
    if (cur) {
      db.prepare(
        `UPDATE reservations SET customer_id = ?, customer_name = ?, phone = ?, table_id = ?, staff_name = ?, service = ?, start_at = ?,
           duration_minutes = ?, party_size = ?, note = ?, ${BUMP} WHERE id = ?`,
      ).run(customerId, input.customerName, input.phone, input.tableId, input.staffName, input.service, input.startAt,
        input.durationMinutes, input.partySize, input.note, now, getDeviceId(), cur.id);
      return getReservation(cur.id)!;
    }
    const m = newSyncMeta();
    db.prepare(
      `INSERT INTO reservations (id, created_at, updated_at, deleted_at, version, device_id, ${COLS})
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'booked', NULL)`,
    ).run(m.id, m.createdAt, m.updatedAt, m.deviceId, customerId, input.customerName, input.phone, input.tableId, input.staffName,
      input.service, input.startAt, input.durationMinutes, input.partySize, input.deposit, input.depositMethod, input.note);
    if (input.deposit > 0) {
      createCashEntry({
        type: 'income',
        amount: input.deposit,
        category: 'Tiền cọc đặt chỗ',
        method: input.depositMethod!,
        note: `Cọc ${input.customerName}${input.phone ? ` · ${input.phone}` : ''} — hẹn ${hhmm(input.startAt)} ${new Date(input.startAt).toLocaleDateString('vi-VN')}`,
      });
    }
    return getReservation(m.id)!;
  });
}

function mustBooked(id: ID): ReservationView {
  const r = getReservation(id);
  if (!r) throw new Error('Không tìm thấy lịch đặt');
  if (r.status !== 'booked') throw new Error(`Lịch này ${r.status === 'arrived' ? 'khách đã tới' : 'đã đóng'}`);
  return r;
}

function setStatus(id: ID, status: ReservationStatus, extra: { orderId?: ID; depositSettled?: boolean } = {}): void {
  getDb()
    .prepare(`UPDATE reservations SET status = ?, order_id = COALESCE(?, order_id), deposit_settled = COALESCE(?, deposit_settled), ${BUMP} WHERE id = ?`)
    .run(status, extra.orderId ?? null, extra.depositSettled === undefined ? null : extra.depositSettled ? 1 : 0, nowIso(), getDeviceId(), id);
}

/**
 * Khách tới: bàn đã xếp → mở đơn (gắn khách, ghi chú "Đặt trước"); phòng có bảng giá giờ thì bắt đầu giờ
 * (`startTimer` = gói có tính giờ). Bàn đang có khách khác → báo lỗi (chuyển lịch sang bàn khác trước).
 */
export function checkInReservation(id: ID, startTimer: boolean): ReservationView {
  return transaction(() => {
    const r = mustBooked(id);
    let orderId: ID | undefined;
    if (r.tableId) {
      const table = getTable(r.tableId);
      if (!table) throw new Error('Bàn đã bị xoá — sửa lịch, chọn bàn khác');
      if (hasOpenOrder(table.id)) throw new Error(`${table.name} đang có khách — sửa lịch sang bàn khác trước`);
      orderId = createDraftOrder(table.id);
      const note = `Đặt trước: ${r.customerName}${r.partySize > 1 ? ` (${r.partySize} người)` : ''}${r.service ? ` · ${r.service}` : ''}`;
      getDb().prepare(`UPDATE orders SET customer_id = ?, note = ?, ${BUMP} WHERE id = ?`).run(r.customerId, note, nowIso(), getDeviceId(), orderId);
      const rate = table.timeRateId ? getRate(table.timeRateId) : null;
      if (startTimer && rate?.isActive) insertSession(orderId, table.id, rate.id);
    }
    setStatus(r.id, 'arrived', { orderId });
    return getReservation(r.id)!;
  });
}

/** Huỷ lịch; `refund` = trả lại cọc cho khách (ghi phiếu chi). */
export function cancelReservation(id: ID, refund: boolean): ReservationView {
  return transaction(() => {
    const r = mustBooked(id);
    if (refund && r.deposit > 0) {
      createCashEntry({
        type: 'expense',
        amount: r.deposit,
        category: 'Hoàn tiền cọc',
        method: r.depositMethod ?? 'cash',
        note: `Hoàn cọc ${r.customerName} — huỷ lịch ${hhmm(r.startAt)}`,
      });
    }
    setStatus(r.id, 'cancelled', { depositSettled: refund && r.deposit > 0 ? true : undefined });
    return getReservation(r.id)!;
  });
}

/** Khách không tới: giữ cọc (đã ghi thu lúc đặt). */
export function markNoShow(id: ID): ReservationView {
  return transaction(() => {
    const r = mustBooked(id);
    setStatus(r.id, 'no_show', { depositSettled: r.deposit > 0 ? true : undefined });
    return getReservation(r.id)!;
  });
}

/** Cọc chưa trừ của lịch gắn với đơn (để trừ khi thanh toán). */
export function depositForOrder(orderId: ID): { reservationId: ID; customerName: string; amount: number } | null {
  const r = getDb()
    .prepare("SELECT id, customer_name, deposit FROM reservations WHERE order_id = ? AND deleted_at IS NULL AND deposit > 0 AND deposit_settled = 0 AND status = 'arrived' LIMIT 1")
    .get(orderId) as { id: string; customer_name: string; deposit: number } | undefined;
  return r ? { reservationId: r.id, customerName: r.customer_name, amount: r.deposit } : null;
}

/** Đã trừ cọc vào đơn `orderCode`: ghi phiếu chi để sổ quỹ không tính cọc hai lần (cọc đã thu lúc đặt). */
export function settleDeposit(reservationId: ID, orderCode: string): void {
  transaction(() => {
    const r = getReservation(reservationId);
    if (!r || r.depositSettled || r.deposit <= 0) return;
    createCashEntry({
      type: 'expense',
      amount: r.deposit,
      category: 'Trừ tiền cọc vào đơn',
      method: 'cash',
      note: `Cọc của ${r.customerName} đã trừ vào đơn ${orderCode}`,
    });
    setStatus(r.id, r.status, { depositSettled: true });
  });
}

export type { Reservation };
