/**
 * Kiểm kho: số đếm thực tế → phiếu điều chỉnh ± (theo số lượng, lô, serial), lý do lưu ở phiếu, thu ngân bị chặn.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { listBatches, today } from './batches';
import { getProduct } from './products';
import { receiveStock } from './receiving';
import { listSerials, listStockHistory } from './stock';
import { countStock } from './stock-count';

const dir = mkdtempSync(join(tmpdir(), 'pos-stock-count-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

function product(opts: { serial?: boolean; batches?: boolean } = {}): string {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, cost_price, sale_price, track_batches)
       VALUES (?, ?, ?, 1, ?, ?, 'Hàng thử', ?, 10000, 15000, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, `SKU-${m.id.slice(0, 8)}`, opts.serial ? 'serial' : 'quantity', opts.batches ? 1 : 0);
  return m.id;
}

const stock = (id: string) => getProduct(id)!.stockQty;
const setUser = (role: 'owner' | 'cashier' | null) =>
  role
    ? getDb()
        .prepare("INSERT INTO settings (key, value) VALUES ('pos_user', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify({ id: 'u1', name: 'Test', email: 't@x.vn', role, mustChangePassword: false }))
    : getDb().prepare("DELETE FROM settings WHERE key = 'pos_user'").run();

describe('Kiểm kho', () => {
  before(() => openDatabase(join(dir, 'pos.sqlite')));

  test('theo số lượng: thiếu → phiếu âm, dư → phiếu dương; lý do + ghi chú lưu ở phiếu', () => {
    const p = product();
    receiveStock({ productId: p, qty: 10, unitCost: 10000 });

    const short = countStock({ productId: p, counted: 7, reason: 'lost', note: 'Đếm cuối ngày' });
    assert.deepEqual([short.qtyChange, short.valueChange, short.movements, stock(p)], [-3, -30000, 1, 7]);

    const over = countStock({ productId: p, counted: 9, reason: 'count' });
    assert.deepEqual([over.qtyChange, stock(p)], [2, 9]);

    const [last, prev] = listStockHistory(p);
    assert.deepEqual([last!.type, last!.qtyChange, last!.reason], ['adjustment', 2, 'count']);
    assert.deepEqual([prev!.qtyChange, prev!.reason, prev!.note], [-3, 'lost', 'Đếm cuối ngày']);
  });

  test('số đếm khớp tồn → báo lỗi, không ghi phiếu; số đếm âm / lẻ → báo lỗi', () => {
    const p = product();
    receiveStock({ productId: p, qty: 5, unitCost: 10000 });
    assert.throws(() => countStock({ productId: p, counted: 5, reason: 'count' }), /khớp tồn kho/);
    assert.throws(() => countStock({ productId: p, counted: -1, reason: 'count' }), /số nguyên từ 0/);
    assert.throws(() => countStock({ productId: p, counted: 2.5, reason: 'count' }), /số nguyên từ 0/);
    assert.equal(listStockHistory(p).length, 1);
  });

  test('theo lô: điều chỉnh từng lô bằng giá vốn của lô; hàng không gắn lô là dòng batchId null', () => {
    const p = product({ batches: true });
    // Tồn từ trước khi bật quản lý lô (phiếu không có batch_id)
    getDb().prepare('UPDATE products SET track_batches = 0 WHERE id = ?').run(p);
    receiveStock({ productId: p, qty: 4, unitCost: 9000 });
    getDb().prepare('UPDATE products SET track_batches = 1 WHERE id = ?').run(p);
    receiveStock({ productId: p, qty: 10, unitCost: 8000, batchNo: 'A1', expiryDate: today(30) });
    receiveStock({ productId: p, qty: 6, unitCost: 7000, batchNo: 'B2', expiryDate: today(60) });
    const [a, b] = listBatches(p);

    const r = countStock({
      productId: p,
      reason: 'expired',
      batches: [
        { batchId: a!.id, counted: 8 },
        { batchId: b!.id, counted: 6 },
        { batchId: null, counted: 0 },
      ],
    });
    assert.deepEqual([r.qtyChange, r.valueChange, r.movements], [-6, -2 * 8000 - 4 * 10000, 2]);
    assert.deepEqual(listBatches(p).map((x) => [x.batchNo, x.remaining]), [['A1', 8], ['B2', 6]]);
    assert.equal(stock(p), 14);
    assert.throws(() => countStock({ productId: p, reason: 'count', batches: [{ batchId: 'khong-co', counted: 1 }] }), /Không tìm thấy lô/);
  });

  test('theo serial: không thấy → Thất lạc (−1), tìm lại được → Trong kho (+1)', () => {
    const p = product({ serial: true });
    receiveStock({ productId: p, serials: ['SN1', 'SN2', 'SN3'], unitCost: 5000000 });
    const sn = (code: string) => listSerials(p).find((s) => s.serial === code)!;

    const r = countStock({ productId: p, reason: 'lost', missingSerialIds: [sn('SN1').id, sn('SN2').id] });
    assert.deepEqual([r.qtyChange, r.valueChange, stock(p), sn('SN1').status], [-2, -10000000, 1, 'lost']);
    assert.throws(() => countStock({ productId: p, reason: 'lost', missingSerialIds: [sn('SN1').id] }), /không còn trong kho/);

    countStock({ productId: p, reason: 'count', foundSerialIds: [sn('SN2').id] });
    assert.deepEqual([stock(p), sn('SN2').status, sn('SN1').status], [2, 'in_stock', 'lost']);
  });

  test('thu ngân không được điều chỉnh; chủ shop / máy kích hoạt bằng mã thì được; dịch vụ không có kho', () => {
    const p = product();
    receiveStock({ productId: p, qty: 3, unitCost: 10000 });
    setUser('cashier');
    assert.throws(() => countStock({ productId: p, counted: 1, reason: 'count' }), /chủ cửa hàng/);
    setUser('owner');
    assert.equal(countStock({ productId: p, counted: 1, reason: 'count' }).qtyChange, -2);
    setUser(null);
    assert.equal(countStock({ productId: p, counted: 2, reason: 'count' }).qtyChange, 1);

    getDb().prepare('UPDATE products SET is_service = 1 WHERE id = ?').run(p);
    assert.throws(() => countStock({ productId: p, counted: 0, reason: 'count' }), /Dịch vụ/);
  });
});
