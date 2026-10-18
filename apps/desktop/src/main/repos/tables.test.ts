/**
 * Bàn + order tại bàn (bước I1). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { cancelOrder, getOrder, payDraft } from './orders';
import { getSettings, updateSettings } from './settings';
import { ensureDefaultStaff } from './staff';
import {
  addTableItems,
  cancelTableOrder,
  createTables,
  getTableOrder,
  listTables,
  markSent,
  moveTable,
  removeTable,
  saveTable,
  unsentLines,
  updateTableItem,
} from './tables';

const dir = mkdtempSync(join(tmpdir(), 'pos-tables-test-'));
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
const stockOf = (pid: string) =>
  (getDb().prepare('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_movements WHERE product_id = ? AND deleted_at IS NULL').get(pid) as { n: number }).n;
const recomputeStock = (pid: string) =>
  getDb().prepare('UPDATE products SET stock_qty = (SELECT COALESCE(SUM(qty_change), 0) FROM stock_movements WHERE product_id = ?) WHERE id = ?').run(pid, pid);

describe('Bàn và order tại bàn', () => {
  let coffee = ''; // dịch vụ (pha chế) — không trừ kho
  let beer = ''; // hàng có tồn kho
  let phone = ''; // hàng serial — không bán tại bàn
  let t1 = '';
  let t2 = '';

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    coffee = insert('products', { sku: 'CF', name: 'Cà phê sữa', tracking_mode: 'quantity', is_service: 1, cost_price: 8_000, sale_price: 25_000 });
    beer = insert('products', { sku: 'BIA', name: 'Bia lon', tracking_mode: 'quantity', cost_price: 12_000, sale_price: 20_000 });
    phone = insert('products', { sku: 'DT', name: 'Điện thoại', tracking_mode: 'serial', cost_price: 1, sale_price: 2 });
    insert('stock_movements', { product_id: beer, type: 'purchase', qty_change: 10, unit_cost: 12_000 });
    recomputeStock(beer);
    updateSettings({ ...getSettings(), bankBin: '970436', bankAccountNo: '0123456789', bankAccountName: 'QUAN TEST' });
  });

  test('tạo bàn, tên trùng bị từ chối, tạo nhanh bỏ qua tên đã có, sắp xếp số tự nhiên', () => {
    t1 = saveTable(null, { name: 'Bàn 1', area: 'Tầng 1' }).id;
    assert.throws(() => saveTable(null, { name: 'bàn 1', area: null }), /Đã có bàn/);
    assert.equal(createTables(['Bàn 1', 'Bàn 2', 'Bàn 10'], 'Tầng 1'), 2);
    t2 = listTables().find((t) => t.name === 'Bàn 2')!.id;
    assert.deepEqual(
      listTables().map((t) => t.name),
      ['Bàn 1', 'Bàn 2', 'Bàn 10'],
    );
    assert.ok(listTables().every((t) => t.order === null));
  });

  test('gọi món mở đơn draft, bấm thêm cùng món chưa gửi bếp thì cộng dồn, ghi chú khác thì tách dòng', () => {
    addTableItems(t1, [{ productId: coffee, qty: 1 }]);
    addTableItems(t1, [{ productId: coffee, qty: 1 }]);
    const d = addTableItems(t1, [
      { productId: coffee, qty: 1, note: 'Ít đá' },
      { productId: beer, qty: 3 },
    ]);
    assert.equal(d.order.status, 'draft');
    assert.equal(d.order.tableId, t1);
    assert.equal(d.tableName, 'Bàn 1');
    assert.deepEqual(
      d.items.map((i) => [i.productName, i.qty, i.note]),
      [
        ['Cà phê sữa', 2, null],
        ['Cà phê sữa', 1, 'Ít đá'],
        ['Bia lon', 3, null],
      ],
    );
    assert.equal(d.order.total, 3 * 25_000 + 3 * 20_000);
    // Chưa trừ kho khi gọi món
    assert.equal(stockOf(beer), 10);
    const view = listTables().find((t) => t.id === t1)!;
    assert.equal(view.order?.itemCount, 6);
    assert.equal(view.order?.unsentCount, 3);
  });

  test('không nhận hàng serial tại bàn; bàn đang có khách không xoá được', () => {
    assert.throws(() => addTableItems(t1, [{ productId: phone, qty: 1 }]), /serial/);
    assert.throws(() => removeTable(t1), /đang có khách/);
  });

  test('gửi bếp: món đã gửi giảm số lượng → trả phần huỷ; tăng → thêm dòng mới chưa gửi', () => {
    const d = getTableOrder(t1)!;
    const unsent = unsentLines(d.order.id);
    assert.equal(unsent.lines.length, 3);
    markSent(unsent.ids);
    assert.equal(unsentLines(d.order.id).ids.length, 0);

    const beerLine = getTableOrder(t1)!.items.find((i) => i.productId === beer)!;
    const down = updateTableItem(beerLine.id, { qty: 1 });
    assert.deepEqual(down.cancelled, [{ name: 'Bia lon', qty: 2, options: null, note: null }]);
    const up = updateTableItem(beerLine.id, { qty: 3 });
    assert.equal(up.cancelled.length, 0);
    const beers = up.detail!.items.filter((i) => i.productId === beer);
    assert.deepEqual(
      beers.map((i) => [i.qty, i.kitchenSentAt === null]),
      [
        [1, false],
        [2, true],
      ],
    );
    assert.equal(up.detail!.order.total, 3 * 25_000 + 3 * 20_000);
  });

  test('chuyển sang bàn trống giữ nguyên đơn; gộp vào bàn đang phục vụ thì dồn món', () => {
    const before = getTableOrder(t1)!;
    const moved = moveTable(t1, t2)!;
    assert.equal(moved.order.id, before.order.id);
    assert.equal(getTableOrder(t1), null);

    addTableItems(t1, [{ productId: coffee, qty: 2, note: 'Mang về' }]);
    const merged = moveTable(t1, t2)!;
    assert.equal(merged.order.id, before.order.id);
    assert.equal(getTableOrder(t1), null);
    assert.equal(merged.items.length, before.items.length + 1);
    assert.equal(merged.order.total, before.order.total + 2 * 25_000);
  });

  test('thanh toán tiền mặt: trừ kho lúc thanh toán, bàn trống lại', () => {
    const d = getTableOrder(t2)!;
    assert.throws(() => payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'cash', received: 1 } }), /chưa đủ tiền/);
    const res = payDraft({ orderId: d.order.id, customerId: null, discount: 10_000, payment: { method: 'cash', received: 200_000 } });
    assert.equal(res.order.status, 'paid');
    assert.equal(res.order.total, d.order.total - 10_000);
    assert.equal(res.change, 200_000 - res.order.total);
    assert.equal(stockOf(beer), 10 - 3);
    assert.equal(getTableOrder(t2), null);
    assert.throws(() => payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'cash', received: 1_000_000 } }), /không còn mở/);
  });

  test('chuyển khoản: chờ thì khoá sửa món; huỷ QR → bàn quay lại đang phục vụ, hoàn kho', () => {
    const d = addTableItems(t1, [{ productId: beer, qty: 2 }]);
    const res = payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'vietqr' } });
    assert.equal(res.order.status, 'pending_payment');
    assert.equal(stockOf(beer), 5);
    assert.equal(listTables().find((t) => t.id === t1)!.order?.status, 'pending_payment');
    assert.throws(() => addTableItems(t1, [{ productId: coffee, qty: 1 }]), /chờ chuyển khoản/);
    assert.throws(() => updateTableItem(d.items[0]!.id, { qty: 5 }), /chờ chuyển khoản/);

    const back = cancelOrder(d.order.id, 'Khách đổi ý');
    assert.equal(back.order.status, 'draft');
    assert.equal(stockOf(beer), 7);
    assert.equal(getTableOrder(t1)?.order.id, d.order.id);
  });

  test('bỏ hết món → bàn trống; huỷ bàn trả món đã gửi bếp để in phiếu huỷ', () => {
    const d = getTableOrder(t1)!;
    assert.equal(updateTableItem(d.items[0]!.id, { qty: 0 }).detail, null);
    assert.equal(getTableOrder(t1), null);

    const o = addTableItems(t1, [{ productId: coffee, qty: 1 }, { productId: beer, qty: 1 }]);
    markSent([o.items[0]!.id]);
    const r = cancelTableOrder(t1, 'Khách về');
    assert.deepEqual(r.cancelled, [{ name: 'Cà phê sữa', qty: 1, options: null, note: null }]);
    assert.equal(getOrder(o.order.id)!.order.status, 'cancelled');
    assert.equal(getTableOrder(t1), null);
    removeTable(t1);
    assert.ok(!listTables().some((t) => t.id === t1));
  });

  test('đổi tuỳ chọn món (thêm trân châu lúc thanh toán): giá tính lại; đã gửi bếp → phiếu huỷ dòng cũ, dòng thành chưa gửi', () => {
    const t = saveTable(null, { name: 'Bàn tuỳ chọn', area: null }).id;
    const sizeL = { group: 'Size', name: 'Size L', price: 6_000 };
    const pearl = { group: 'Topping', name: 'Trân châu', price: 5_000 };
    const d = addTableItems(t, [{ productId: coffee, qty: 2, options: [sizeL] }]);
    const line = d.items[0]!;
    assert.equal(line.unitPrice, 31_000);

    const up = updateTableItem(line.id, { options: [sizeL, pearl], note: 'Ít đá' });
    assert.equal(up.cancelled.length, 0);
    const edited = up.detail!.items[0]!;
    assert.equal(edited.unitPrice, 36_000);
    assert.equal(edited.lineTotal, 72_000);
    assert.equal(edited.note, 'Ít đá');
    assert.equal(up.detail!.order.total, 72_000);

    markSent([line.id]);
    const again = updateTableItem(line.id, { options: [pearl] });
    assert.deepEqual(again.cancelled, [{ name: 'Cà phê sữa', qty: 2, options: 'Size L, Trân châu', note: 'Ít đá' }]);
    assert.equal(again.detail!.items[0]!.kitchenSentAt, null);
    assert.equal(again.detail!.order.total, 2 * 30_000);
    cancelTableOrder(t, 'Xong test');
  });
});

