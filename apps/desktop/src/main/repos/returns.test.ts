/**
 * Trả hàng (bước T). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { getOrder, listOrders, orderReturnStatus } from './orders';
import { salesReport } from './reports';
import { createReturn, listReturns, returnableItems } from './returns';
import { ensureDefaultStaff, getCurrentStaffId } from './staff';

const dir = mkdtempSync(join(tmpdir(), 'pos-return-test-'));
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
const one = <T>(sql: string, ...p: (string | number)[]) => ({ ...(getDb().prepare(sql).get(...p) as object) }) as T;
const stock = (pid: string) => one<{ n: number }>('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_movements WHERE product_id = ?', pid).n;

describe('Trả hàng', () => {
  let order = '';
  let ramLine = '';
  let cpuLine = '';
  let cpu2Line = '';
  let ram = '';
  let s1 = '';
  let s2 = '';
  const today = new Date().toLocaleDateString('sv-SE');

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    ram = insert('products', { sku: 'RAM', name: 'RAM 8GB', tracking_mode: 'quantity', cost_price: 360_000, sale_price: 450_000 });
    const cpu = insert('products', { sku: 'CPU', name: 'CPU i5', tracking_mode: 'serial', cost_price: 2_900_000, sale_price: 3_290_000 });
    insert('stock_movements', { product_id: ram, type: 'purchase', qty_change: 10, unit_cost: 360_000 });
    s1 = insert('product_serials', { product_id: cpu, serial: 'SN1', status: 'sold', cost_price: 2_900_000, received_at: new Date().toISOString() });
    s2 = insert('product_serials', { product_id: cpu, serial: 'SN2', status: 'sold', cost_price: 2_900_000, received_at: new Date().toISOString() });
    // Đơn: 3 RAM (1.350.000) + 2 CPU serial (6.580.000), giảm cả đơn 79.300 (1%) → tổng 7.850.700
    order = insert('orders', { code: 'HD1', staff_id: getCurrentStaffId(), status: 'paid', subtotal: 7_930_000, discount: 79_300, total: 7_850_700, paid_amount: 7_850_700 });
    ramLine = insert('order_items', { order_id: order, product_id: ram, product_name: 'RAM 8GB', qty: 3, unit_price: 450_000, line_total: 1_350_000 });
    cpuLine = insert('order_items', { order_id: order, product_id: cpu, product_name: 'CPU i5', serial_id: s1, qty: 1, unit_price: 3_290_000, line_total: 3_290_000 });
    cpu2Line = insert('order_items', { order_id: order, product_id: cpu, product_name: 'CPU i5', serial_id: s2, qty: 1, unit_price: 3_290_000, line_total: 3_290_000 });
    insert('stock_movements', { product_id: ram, type: 'sale', qty_change: -3, unit_cost: 360_000, ref_id: order });
    insert('stock_movements', { product_id: cpu, serial_id: s1, type: 'sale', qty_change: -1, unit_cost: 2_900_000, ref_id: order });
    insert('stock_movements', { product_id: cpu, serial_id: s2, type: 'sale', qty_change: -1, unit_cost: 2_900_000, ref_id: order });
    insert('payments', { order_id: order, method: 'cash', amount: 7_850_700, status: 'confirmed' });
  });

  test('chưa trả → không có trạng thái trả hàng', () => {
    assert.equal(orderReturnStatus(order), null);
  });

  test('tiền hoàn gợi ý chia đều giảm giá cả đơn', () => {
    const r = returnableItems(order).find((x) => x.orderItemId === ramLine)!;
    assert.deepEqual([r.soldQty, r.returnedQty, r.unitRefund], [3, 0, 445_500]);
  });

  test('trả 1 RAM nhập lại kho, hoàn tiền mặt → phiếu chi sổ thu chi, tồn +1', () => {
    const before = stock(ram);
    const ret = createReturn({ orderId: order, items: [{ orderItemId: ramLine, qty: 1 }], refundMethod: 'cash', restock: true, reason: 'Khách đổi ý' });
    assert.match(ret.code, /^TH\d{6}\d{3}$/);
    assert.equal(ret.refundAmount, 445_500);
    assert.equal(stock(ram), before + 1);
    const cash = one<{ amount: number; category: string; method: string }>("SELECT amount, category, method FROM cash_entries WHERE note LIKE '%HD1%'");
    assert.deepEqual(cash, { amount: 445_500, category: 'Hoàn tiền trả hàng', method: 'cash' });
    assert.equal(returnableItems(order).find((x) => x.orderItemId === ramLine)!.returnedQty, 1);
    assert.equal(orderReturnStatus(order), 'partial');
    assert.equal(listOrders({ returnStatus: 'partial' }).find((o) => o.id === order)?.returnStatus, 'partial');
  });

  test('trả quá số còn lại → lỗi; không chọn gì → lỗi', () => {
    assert.throws(() => createReturn({ orderId: order, items: [{ orderItemId: ramLine, qty: 3 }], refundMethod: 'cash', restock: true }), /chỉ còn trả được 2/);
    assert.throws(() => createReturn({ orderId: order, items: [], refundMethod: 'cash', restock: true }), /ít nhất một/);
  });

  test('serial: nhập lại → về kho; hàng lỗi → "khách trả", không có phiếu kho', () => {
    createReturn({ orderId: order, items: [{ orderItemId: cpuLine, qty: 1 }], refundMethod: 'bank', restock: true });
    assert.equal(one<{ status: string }>('SELECT status FROM product_serials WHERE id = ?', s1).status, 'in_stock');
    const moves = one<{ n: number }>("SELECT COUNT(*) AS n FROM stock_movements WHERE serial_id = ? AND type = 'return'", s2).n;
    createReturn({ orderId: order, items: [{ orderItemId: cpu2Line, qty: 1 }], refundMethod: 'none', restock: false, reason: 'Lỗi do khách' });
    assert.equal(one<{ status: string }>('SELECT status FROM product_serials WHERE id = ?', s2).status, 'returned');
    assert.equal(one<{ n: number }>("SELECT COUNT(*) AS n FROM stock_movements WHERE serial_id = ? AND type = 'return'", s2).n, moves);
    assert.equal(listReturns(order).length, 3);
  });

  test('hoàn tiền vượt số còn có thể hoàn của đơn → lỗi', () => {
    assert.throws(() => createReturn({ orderId: order, items: [{ orderItemId: ramLine, qty: 1, refundAmount: 9_000_000 }], refundMethod: 'cash', restock: true }), /vượt/);
  });

  test('báo cáo: doanh thu trừ tiền hoàn, giá vốn trừ hàng nhập lại (theo ngày trả)', () => {
    const r = salesReport(today, today);
    // Tiền hoàn: 445.500 (RAM) + 3.257.100 (CPU, hoàn CK) + 0 (CPU lỗi, không hoàn)
    assert.equal(r.refunds, 445_500 + 3_257_100);
    assert.equal(r.revenue, 7_850_700 - 445_500 - 3_257_100);
    // Giá vốn: bán 3×360k + 2×2,9tr, nhập lại 1 RAM + 1 CPU
    assert.equal(r.cost, 3 * 360_000 + 2 * 2_900_000 - 360_000 - 2_900_000);
  });

  test('trả hết số còn lại → "đã trả toàn phần", đơn vẫn status paid', () => {
    createReturn({ orderId: order, items: [{ orderItemId: ramLine, qty: 2 }], refundMethod: 'none', restock: true });
    const d = getOrder(order)!;
    assert.equal(d.returnStatus, 'full');
    assert.equal(d.order.status, 'paid');
    assert.equal(listOrders({ returnStatus: 'full' }).find((o) => o.id === order)?.returnStatus, 'full');
    assert.equal(listOrders({ returnStatus: 'partial' }).find((o) => o.id === order), undefined);
  });
});
