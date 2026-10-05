/**
 * Tính tiền theo giờ (karaoke, bida…). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { computeTimeCharge, type TimeRatePricing } from '@pos/shared-types';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { getOrder, payDraft } from './orders';
import { ensureDefaultStaff } from './staff';
import {
  addTableItems,
  cancelTableOrder,
  getTableOrder,
  listTables,
  moveTable,
  pauseTimer,
  resumeTimer,
  saveTable,
  startTimer,
  stopTimer,
  tableTimer,
  unsentLines,
  updateTableItem,
} from './tables';
import { listRates, removeRate, saveRate } from './timing';

/** Giờ máy → ISO (hàm tính tiền đọc khung giờ theo giờ máy). */
const at = (h: number, m = 0, day = 5) => new Date(2026, 9, day, h, m).toISOString(); // 05/10/2026 là thứ Hai

describe('Hàm tính tiền giờ', () => {
  const base: TimeRatePricing = { pricePerHour: 60_000, blockMinutes: 1, minMinutes: 0, windows: [] };

  test('tính theo phút, làm tròn nghìn; dưới 1 phút không tính', () => {
    assert.deepEqual(computeTimeCharge(base, at(10), at(11, 30)), { minutes: 90, billedMinutes: 90, amount: 90_000 });
    assert.deepEqual(computeTimeCharge(base, at(10), new Date(Date.parse(at(10)) + 50_000).toISOString()), { minutes: 0, billedMinutes: 0, amount: 0 });
    assert.equal(computeTimeCharge({ ...base, pricePerHour: 100_000 }, at(10), at(10, 7)).amount, 12_000); // 11.666 → 12.000
  });

  test('làm tròn block + tính tối thiểu', () => {
    const r = { ...base, blockMinutes: 15, minMinutes: 60 };
    assert.equal(computeTimeCharge(r, at(10), at(10, 20)).billedMinutes, 60, 'dưới tối thiểu → tính 60 phút');
    assert.deepEqual(computeTimeCharge(r, at(10), at(11, 16)), { minutes: 76, billedMinutes: 90, amount: 90_000 });
  });

  test('khung giờ tối giá riêng: phút nào tính giá phút đó', () => {
    const r = { ...base, windows: [{ days: [], from: '18:00', to: '24:00', pricePerHour: 120_000 }] };
    // 17:30–18:30: 30 phút giá thường + 30 phút giá tối
    assert.equal(computeTimeCharge(r, at(17, 30), at(18, 30)).amount, 30_000 + 60_000);
  });

  test('khung qua nửa đêm và chỉ áp dụng ngày chọn', () => {
    // Thứ Bảy 22:00 → 02:00; 03/10/2026 là thứ Bảy
    const r = { ...base, windows: [{ days: [6], from: '22:00', to: '02:00', pricePerHour: 120_000 }] };
    assert.equal(computeTimeCharge(r, at(23, 0, 3), at(1, 0, 4)).amount, 240_000, 'đêm thứ Bảy qua 0h vẫn giá khung');
    assert.equal(computeTimeCharge(r, at(23, 0, 4), at(1, 0, 5)).amount, 120_000, 'đêm Chủ nhật → giá thường');
  });

  test('trừ thời gian tạm dừng', () => {
    const pauses = [{ from: at(10, 30), to: at(11, 0) }];
    assert.deepEqual(computeTimeCharge(base, at(10), at(11, 30), pauses), { minutes: 60, billedMinutes: 60, amount: 60_000 });
    // Đang tạm dừng (to = null) → tính tới lúc bắt đầu dừng
    assert.equal(computeTimeCharge(base, at(10), at(12), [{ from: at(10, 45), to: null }]).minutes, 45);
  });
});

const dir = mkdtempSync(join(tmpdir(), 'pos-timing-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

function insert(table: string, data: Record<string, unknown>): string {
  const m = newSyncMeta();
  const row: Record<string, unknown> = { id: m.id, created_at: m.createdAt, updated_at: m.updatedAt, version: 1, device_id: m.deviceId, ...data };
  const cols = Object.keys(row);
  getDb()
    .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...(cols.map((c) => row[c]) as (string | number | null)[]));
  return String(row['id']);
}

/** Lùi giờ bắt đầu phiên đang chạy của bàn `minutes` phút (giả lập khách đã hát từ trước). */
const rewind = (tableId: string, minutes: number) =>
  getDb()
    .prepare("UPDATE time_sessions SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?) WHERE table_id = ? AND ended_at IS NULL")
    .run(`-${minutes} minutes`, tableId);

describe('Tính giờ cho phòng', () => {
  let beer = '';
  let room1 = '';
  let room2 = '';
  let plain = '';
  let rate = '';

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    beer = insert('products', { sku: 'BIA', name: 'Bia lon', tracking_mode: 'quantity', is_service: 1, cost_price: 10_000, sale_price: 20_000 });
  });

  test('bảng giá: kiểm dữ liệu, tự tạo sản phẩm dịch vụ đơn vị giờ', () => {
    assert.throws(() => saveRate(null, { name: '', pricePerHour: 1, blockMinutes: 1, minMinutes: 0, windows: [], isActive: true }), /Nhập tên/);
    assert.throws(
      () => saveRate(null, { name: 'Sai', pricePerHour: 100_000, blockMinutes: 1, minMinutes: 0, windows: [{ days: [], from: '25:00', to: '02:00', pricePerHour: 1 }], isActive: true }),
      /Khung giờ 1/,
    );
    const r = saveRate(null, { name: 'Phòng thường', pricePerHour: 120_000, blockMinutes: 1, minMinutes: 0, windows: [], isActive: true });
    rate = r.id;
    const p = getDb().prepare('SELECT name, unit, is_service, sale_price FROM products WHERE id = ?').get(r.productId) as Record<string, unknown>;
    assert.deepEqual({ ...p }, { name: 'Tiền giờ · Phòng thường', unit: 'giờ', is_service: 1, sale_price: 120_000 });
    assert.throws(() => saveRate(null, { name: 'phòng thường', pricePerHour: 1, blockMinutes: 1, minMinutes: 0, windows: [], isActive: true }), /Đã có/);

    room1 = saveTable(null, { name: 'Phòng 1', area: null, timeRateId: rate }).id;
    room2 = saveTable(null, { name: 'Phòng 2', area: null, timeRateId: rate }).id;
    plain = saveTable(null, { name: 'Bàn ngoài', area: null }).id;
    assert.equal(listTables().find((t) => t.id === room1)!.timeRateId, rate);
    // Sửa tên không gửi timeRateId → giữ bảng giá
    saveTable(room1, { name: 'Phòng 1', area: 'Tầng 1' });
    assert.equal(listTables().find((t) => t.id === room1)!.timeRateId, rate);
  });

  test('bắt đầu giờ mở đơn trống (không bị xoá); bàn không có bảng giá thì báo', () => {
    assert.throws(() => startTimer(plain), /chưa gắn bảng giá/);
    const t = startTimer(room1);
    assert.equal(t.rateName, 'Phòng thường');
    assert.ok(getTableOrder(room1), 'phòng đang tính giờ có đơn dù chưa gọi món');
    assert.throws(() => startTimer(room1), /đang tính giờ rồi/);
    const view = listTables().find((x) => x.id === room1)!;
    assert.ok(view.order && view.timer);
  });

  test('tạm dừng / tiếp tục; tiền tạm tính tăng theo thời gian', () => {
    rewind(room1, 30);
    assert.equal(tableTimer(room1)!.amount, 60_000);
    assert.equal(pauseTimer(room1).paused, true);
    assert.throws(() => pauseTimer(room1), /tạm dừng rồi/);
    assert.equal(resumeTimer(room1).paused, false);
  });

  test('gọi món không gửi bếp tiền giờ; chưa dừng giờ thì không thanh toán được', () => {
    const d = addTableItems(room1, [{ productId: beer, qty: 2 }]);
    assert.throws(() => payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'cash', received: 1_000_000 } }), /dừng giờ/);
  });

  test('dừng giờ → thêm dòng tiền giờ (không đổi số lượng, không gửi bếp) rồi thanh toán', () => {
    const d = stopTimer(room1)!;
    const line = d.items.find((i) => i.timeSessionId)!;
    assert.match(line.productName, /^Tiền giờ Phòng 1 · \d\d:\d\d–\d\d:\d\d \(30 phút\)$/);
    assert.equal(line.lineTotal, 60_000);
    assert.equal(d.order.total, 60_000 + 40_000);
    assert.equal(tableTimer(room1), null);
    assert.deepEqual(unsentLines(d.order.id).lines.map((l) => l.name), ['Bia lon'], 'tiền giờ không lên phiếu bếp');
    assert.throws(() => updateTableItem(line.id, { qty: 2 }), /không đổi số lượng/);
    const paid = payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'cash', received: 100_000 } });
    assert.equal(paid.order.status, 'paid');
    assert.equal(getTableOrder(room1), null);
  });

  test('dừng khi chưa đủ 1 phút và chưa gọi món → bàn trống lại', () => {
    startTimer(room2);
    assert.equal(stopTimer(room2), null);
    assert.equal(getTableOrder(room2), null);
  });

  test('chuyển phòng: chốt tiền phòng cũ, phòng mới tính tiếp', () => {
    startTimer(room1);
    rewind(room1, 60);
    const d = moveTable(room1, room2)!;
    assert.equal(d.items.filter((i) => i.timeSessionId).length, 1);
    assert.match(d.items[0]!.productName, /Phòng 1/);
    assert.equal(d.order.total, 120_000);
    assert.ok(tableTimer(room2), 'phòng mới đang tính giờ');
    assert.equal(tableTimer(room1), null);
    // Chuyển sang bàn không tính giờ: chốt giờ, không mở phiên mới
    const d2 = moveTable(room2, plain)!;
    assert.equal(tableTimer(plain), null);
    assert.equal(d2.order.id, d.order.id);
  });

  test('bỏ dòng tiền giờ thì phiên cũng bỏ; huỷ đơn thì phiên đang chạy không tính tiền', () => {
    const d = getTableOrder(plain)!;
    const line = d.items.find((i) => i.timeSessionId)!;
    const after = updateTableItem(line.id, { qty: 0 });
    assert.equal(after.detail, null, 'hết món → bàn trống');
    const s = getDb().prepare('SELECT deleted_at FROM time_sessions WHERE order_item_id = ?').get(line.id) as { deleted_at: string | null };
    assert.ok(s.deleted_at);

    startTimer(room1);
    rewind(room1, 45);
    const r = cancelTableOrder(room1);
    assert.deepEqual(r.cancelled, [], 'tiền giờ không in phiếu huỷ bếp');
    const ses = getDb().prepare("SELECT amount FROM time_sessions WHERE table_id = ? ORDER BY rowid DESC LIMIT 1").get(room1) as { amount: number };
    assert.equal(ses.amount, 0);
    assert.equal(getOrder(getDb().prepare("SELECT id FROM orders WHERE status = 'cancelled' ORDER BY rowid DESC").get()!['id'] as string)!.order.status, 'cancelled');
  });

  test('xoá bảng giá: chặn khi đang tính giờ, xoá xong các phòng bỏ gắn', () => {
    startTimer(room2);
    assert.throws(() => removeRate(rate), /đang tính giờ/);
    stopTimer(room2);
    removeRate(rate);
    assert.equal(listRates().length, 0);
    assert.equal(listTables().find((t) => t.id === room1)!.timeRateId, null);
  });
});
