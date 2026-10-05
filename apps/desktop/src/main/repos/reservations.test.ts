/**
 * Đặt chỗ / lịch hẹn. Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { ReservationInput } from '@shared/ipc';
import { closeDatabase, getDb, newSyncMeta, openDatabase, transaction } from '../db/database';
import { listCashEntries } from './cashbook';
import { getOrder, payDraft } from './orders';
import { cancelReservation, checkInReservation, depositForOrder, listReservations, markNoShow, saveReservation, settleDeposit } from './reservations';
import { ensureDefaultStaff } from './staff';
import { addTableItems, getTableOrder, listTables, saveTable, tableTimer } from './tables';
import { saveRate } from './timing';

const dir = mkdtempSync(join(tmpdir(), 'pos-resv-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const base = (patch: Partial<ReservationInput> = {}): ReservationInput => ({
  customerName: 'Anh Nam',
  phone: '0912 345 678',
  tableId: null,
  staffName: null,
  service: null,
  startAt: inHours(1),
  durationMinutes: 120,
  partySize: 4,
  deposit: 0,
  depositMethod: null,
  note: null,
  ...patch,
});
const cash = () => listCashEntries({}).filter((e) => e.category.includes('cọc'));

describe('Đặt chỗ / lịch hẹn', () => {
  let room = '';
  let table = '';
  let beer = '';

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    const m = newSyncMeta();
    getDb()
      .prepare(
        `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, is_service, sale_price)
         VALUES (?, ?, ?, 1, ?, 'BIA', 'Bia', 'quantity', 1, 20000)`,
      )
      .run(m.id, m.createdAt, m.updatedAt, m.deviceId);
    beer = m.id;
    const rate = saveRate(null, { name: 'Phòng thường', pricePerHour: 120_000, blockMinutes: 1, minMinutes: 0, windows: [], isActive: true });
    room = saveTable(null, { name: 'Phòng 1', area: null, timeRateId: rate.id }).id;
    table = saveTable(null, { name: 'Bàn 2', area: null }).id;
  });

  test('kiểm dữ liệu; đặt mới gắn / tạo khách theo SĐT', () => {
    assert.throws(() => saveReservation(null, base({ customerName: ' ' })), /Nhập tên khách/);
    assert.throws(() => saveReservation(null, base({ phone: '09a' })), /chữ số/);
    assert.throws(() => saveReservation(null, base({ deposit: 100_000 })), /hình thức nhận cọc/);
    const r = saveReservation(null, base({ tableId: room }));
    assert.equal(r.status, 'booked');
    assert.equal(r.tableName, 'Phòng 1');
    assert.ok(r.customerId, 'tạo khách mới theo SĐT');
    const again = saveReservation(null, base({ tableId: table, startAt: inHours(5) }));
    assert.equal(again.customerId, r.customerId, 'cùng SĐT → cùng khách');
  });

  test('trùng giờ cùng phòng / cùng nhân viên bị chặn; khác giờ thì được', () => {
    assert.throws(() => saveReservation(null, base({ customerName: 'Chị Hoa', phone: null, tableId: room, startAt: inHours(2) })), /Phòng 1 đã có khách Anh Nam/);
    saveReservation(null, base({ customerName: 'Chị Hoa', phone: null, tableId: room, startAt: inHours(3.5) }));
    saveReservation(null, base({ customerName: 'Khách nail 1', phone: null, staffName: 'Thợ Lan', startAt: inHours(10), durationMinutes: 60 }));
    assert.throws(
      () => saveReservation(null, base({ customerName: 'Khách nail 2', phone: null, staffName: 'thợ lan', startAt: inHours(10.5), durationMinutes: 60 })),
      /Thợ Lan đã có lịch với Khách nail 1/,
    );
  });

  test('sơ đồ bàn hiện lịch sắp tới của phòng', () => {
    const v = listTables().find((t) => t.id === room)!;
    assert.equal(v.reservation?.customerName, 'Anh Nam');
    assert.equal(listTables().find((t) => t.id === table)!.reservation, null, 'lịch 5 giờ nữa chưa hiện');
  });

  test('cọc ghi phiếu thu; khách tới mở đơn ở phòng + bắt đầu giờ; thanh toán tiền mặt trừ cọc', () => {
    const r = saveReservation(null, base({ customerName: 'Sinh nhật Bin', phone: null, tableId: table, startAt: inHours(-0.1), durationMinutes: 60, deposit: 200_000, depositMethod: 'bank' }));
    assert.deepEqual(cash().map((e) => [e.type, e.amount, e.method]), [['income', 200_000, 'bank']]);
    assert.throws(() => saveReservation(r.id, base({ ...r, deposit: 300_000 })), /Đã ghi tiền cọc/);

    const first = listReservations(inHours(-24), inHours(24)).find((x) => x.tableId === room && x.customerName === 'Anh Nam')!;
    const a = checkInReservation(first.id, true);
    assert.equal(a.status, 'arrived');
    assert.ok(tableTimer(room), 'phòng tính giờ bắt đầu luôn');
    assert.match(getOrder(a.orderId!)!.order.note ?? '', /Đặt trước: Anh Nam \(4 người\)/);
    assert.equal(getOrder(a.orderId!)!.customer?.name, 'Anh Nam');
    assert.throws(() => checkInReservation(first.id, true), /khách đã tới/);

    const b = checkInReservation(r.id, true);
    assert.equal(tableTimer(table), null, 'bàn không có bảng giá → không tính giờ');
    addTableItems(table, [{ productId: beer, qty: 15 }]); // 300.000
    const dep = depositForOrder(b.orderId!)!;
    assert.equal(dep.amount, 200_000);
    // Như tables.pay: khách đưa thêm 100.000 + cọc 200.000
    const paid = transaction(() => {
      const res = payDraft({ orderId: b.orderId!, customerId: null, discount: 0, payment: { method: 'cash', received: 100_000 + dep.amount } });
      settleDeposit(dep.reservationId, res.order.code);
      return res;
    });
    assert.equal(paid.order.total, 300_000, 'doanh thu vẫn đủ 300.000');
    assert.equal(paid.change, 0);
    assert.equal(depositForOrder(b.orderId!), null, 'đã trừ cọc');
    // Sổ quỹ: +200k cọc (chuyển khoản) − 200k tiền mặt "trừ cọc" + 300k bán hàng tiền mặt = khớp tiền thật
    assert.deepEqual(
      cash().map((e) => [e.type, e.amount, e.method]).sort(),
      [
        ['expense', 200_000, 'cash'],
        ['income', 200_000, 'bank'],
      ],
    );
    assert.equal(getTableOrder(table), null);
  });

  test('huỷ lịch có hoàn cọc; khách không tới giữ cọc', () => {
    const c = saveReservation(null, base({ customerName: 'Khách huỷ', phone: null, startAt: inHours(30), deposit: 50_000, depositMethod: 'cash' }));
    const before = cash().length;
    assert.equal(cancelReservation(c.id, true).status, 'cancelled');
    assert.equal(cash().length, before + 1);
    assert.ok(cash().some((e) => e.category === 'Hoàn tiền cọc' && e.amount === 50_000));
    assert.throws(() => cancelReservation(c.id, true), /đã đóng/);

    const n = saveReservation(null, base({ customerName: 'Khách bùng', phone: null, startAt: inHours(40), deposit: 70_000, depositMethod: 'cash' }));
    const before2 = cash().length;
    assert.equal(markNoShow(n.id).status, 'no_show');
    assert.equal(cash().length, before2, 'giữ cọc — không ghi phiếu chi');
    // Lịch đã huỷ không chặn giờ đó nữa
    saveReservation(null, base({ customerName: 'Khách khác', phone: null, startAt: inHours(30) }));
  });
});
