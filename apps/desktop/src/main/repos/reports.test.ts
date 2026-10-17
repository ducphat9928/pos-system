/**
 * Báo cáo doanh thu / lãi gộp (bước R). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { dayReport, salesReport } from './reports';

const dir = mkdtempSync(join(tmpdir(), 'pos-report-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

/** Giờ máy → ISO (DB lưu UTC, báo cáo nhóm theo giờ máy). */
const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 0).toISOString();

function insert(table: string, data: Record<string, unknown>, createdAt: string): void {
  const m = newSyncMeta();
  const row: Record<string, unknown> = { id: m.id, created_at: createdAt, updated_at: createdAt, version: 1, device_id: m.deviceId, ...data };
  const cols = Object.keys(row);
  getDb()
    .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...(cols.map((c) => row[c]) as (string | number | null)[]));
}

let n = 0;
/** Một đơn: dòng [sản phẩm, SL, đơn giá, giá vốn]; giảm giá cả đơn. */
function order(createdAt: string, lines: [string, number, number, number][], opts: { discount?: number; status?: string; method?: string } = {}) {
  const id = `o${++n}`;
  const subtotal = lines.reduce((s, [, q, p]) => s + q * p, 0);
  const total = subtotal - (opts.discount ?? 0);
  insert('orders', { id, code: `HD${n}`, staff_id: 'st', status: opts.status ?? 'paid', subtotal, discount: opts.discount ?? 0, total, paid_amount: total }, createdAt);
  for (const [pid, qty, price, cost] of lines) {
    insert('order_items', { order_id: id, product_id: pid, product_name: pid === 'pR' ? 'RAM 8GB' : 'SSD 512GB', qty, unit_price: price, line_total: qty * price }, createdAt);
    insert('stock_movements', { product_id: pid, type: 'sale', qty_change: -qty, unit_cost: cost, ref_id: id }, createdAt);
  }
  insert('payments', { order_id: id, method: opts.method ?? 'cash', amount: total, status: 'confirmed' }, createdAt);
}

describe('Báo cáo doanh thu trên máy POS', () => {
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    insert('staff', { id: 'st', name: 'Thu ngân', username: 'tn', role: 'cashier' }, at(1, 8));
    for (const [id, name] of [['pR', 'RAM 8GB'], ['pS', 'SSD 512GB']]) {
      insert('products', { id, sku: id, name, tracking_mode: 'quantity' }, at(1, 8));
    }
    order(at(1, 0) /* 00:00 ngày 1 giờ máy */, [['pR', 2, 450_000, 360_000]]);
    order(at(1, 23), [['pR', 1, 450_000, 360_000], ['pS', 1, 1_290_000, 1_000_000]], { discount: 40_000, method: 'vietqr' });
    order(at(2, 10), [['pS', 1, 1_290_000, 1_000_000]]);
    order(at(2, 11), [['pS', 5, 1_290_000, 1_000_000]], { status: 'cancelled' });
  });

  test('khoảng ngày: doanh thu (đã trừ giảm giá đơn), giá vốn, lãi gộp, theo ngày giờ máy, bỏ đơn huỷ', () => {
    const r = salesReport('2026-10-01', '2026-10-02');
    assert.deepEqual([r.orders, r.revenue, r.cost, r.profit], [3, 900_000 + 1_700_000 + 1_290_000, 720_000 + 1_360_000 + 1_000_000, 3_890_000 - 3_080_000]);
    assert.deepEqual(
      r.days.map((d) => [d.day, d.orders, d.revenue, d.profit]),
      [
        ['2026-10-01', 2, 2_600_000, 2_600_000 - 2_080_000],
        ['2026-10-02', 1, 1_290_000, 290_000],
      ],
    );
    assert.deepEqual(r.topProducts[0], { name: 'SSD 512GB', qty: 2, revenue: 2_580_000 });
    assert.deepEqual(r.methods, [
      { method: 'cash', amount: 2_190_000 },
      { method: 'vietqr', amount: 1_700_000 },
    ]);
  });

  test('chi tiết một ngày: mặt hàng (SL, doanh thu, lãi) + danh sách đơn theo giờ', () => {
    const d = dayReport('2026-10-01');
    assert.deepEqual([d.orderCount, d.revenue, d.cost], [2, 2_600_000, 2_080_000]);
    assert.deepEqual(
      d.items.map((i) => [i.name, i.qty, i.revenue, i.profit]),
      [
        ['RAM 8GB', 3, 1_350_000, 270_000],
        ['SSD 512GB', 1, 1_290_000, 290_000],
      ],
    );
    assert.deepEqual(
      d.orders.map((o) => [o.code, o.total, o.itemCount, o.method]),
      [
        ['HD1', 900_000, 1, 'cash'],
        ['HD2', 1_700_000, 2, 'vietqr'],
      ],
    );
    assert.equal(dayReport('2026-10-03').orderCount, 0);
  });

  test('lọc khung giờ (kể cả qua đêm) + doanh thu theo giờ', () => {
    const morning = salesReport('2026-10-01', '2026-10-02', { hourFrom: 9, hourTo: 12 });
    assert.deepEqual([morning.orders, morning.revenue], [1, 1_290_000]);
    const night = salesReport('2026-10-01', '2026-10-02', { hourFrom: 22, hourTo: 2 });
    assert.deepEqual([night.orders, night.revenue, night.cost], [2, 2_600_000, 2_080_000]);
    const all = salesReport('2026-10-01', '2026-10-02');
    assert.deepEqual(
      all.hours.map((h) => [h.hour, h.orders, h.revenue, h.qty]),
      [
        [0, 1, 900_000, 2],
        [10, 1, 1_290_000, 1],
        [23, 1, 1_700_000, 2],
      ],
    );
    assert.throws(() => salesReport('2026-10-01', '2026-10-02', { hourFrom: 5, hourTo: 5 }), /Khung giờ/);
  });

  test('lọc theo món: doanh thu theo dòng, giá vốn đúng món, số đơn có món, không chia theo phương thức', () => {
    const r = salesReport('2026-10-01', '2026-10-02', { productId: 'pR' });
    assert.deepEqual([r.orders, r.qty, r.revenue, r.cost], [2, 3, 1_350_000, 1_080_000]);
    assert.deepEqual(r.items.map((i) => [i.name, i.qty, i.profit]), [['RAM 8GB', 3, 270_000]]);
    assert.deepEqual(r.methods, []);
    // Món + khung giờ
    assert.equal(salesReport('2026-10-01', '2026-10-02', { productId: 'pS', hourFrom: 20, hourTo: 24 }).revenue, 1_290_000);
    // Chi tiết ngày theo món: chỉ đơn có món đó
    const d = dayReport('2026-10-01', { productId: 'pS' });
    assert.deepEqual(d.orders.map((o) => o.code), ['HD2']);
    assert.deepEqual(d.items.map((i) => i.name), ['SSD 512GB']);
    // Cả kỳ: bảng theo món đủ mọi món, giá vốn từng món
    assert.deepEqual(
      salesReport('2026-10-01', '2026-10-02').items.map((i) => [i.name, i.qty, i.revenue, i.cost]),
      [
        ['SSD 512GB', 2, 2_580_000, 2_000_000],
        ['RAM 8GB', 3, 1_350_000, 1_080_000],
      ],
    );
  });

  test('kiểm tra đầu vào', () => {
    assert.throws(() => salesReport('2026-10-05', '2026-10-01'), /Khoảng ngày/);
    assert.throws(() => salesReport('2025-01-01', '2026-10-01'), /1 năm/);
    assert.throws(() => dayReport('01/10/2026'), /không hợp lệ/);
  });
});
