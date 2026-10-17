/**
 * Lô / hạn dùng (bước J): nhập kho theo lô, chia FEFO khi bán, cảnh báo hết hạn.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { allocateFefo, listBatches, listExpiringBatches, today } from './batches';
import { receiveStock } from './receiving';
import { getProduct } from './products';
import { getSettings, updateSettings } from './settings';
import { createStockMovement } from './stock';

const dir = mkdtempSync(join(tmpdir(), 'pos-batch-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

function product(trackBatches: boolean): string {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, cost_price, sale_price, track_batches)
       VALUES (?, ?, ?, 1, ?, ?, 'Sữa hộp', 'quantity', 8000, 12000, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, `SKU-${m.id.slice(0, 8)}`, trackBatches ? 1 : 0);
  return m.id;
}

describe('Lô / hạn dùng', () => {
  let p = '';
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    p = product(true);
    receiveStock({ productId: p, qty: 10, unitCost: 8000, batchNo: 'a60', expiryDate: today(60) });
    receiveStock({ productId: p, qty: 5, unitCost: 7500, batchNo: 'B10', expiryDate: today(10) });
    receiveStock({ productId: p, qty: 3, unitCost: 7000, batchNo: 'C-OLD', expiryDate: today(-1) });
  });

  test('nhập kho: bắt buộc hạn dùng; cùng số lô + hạn dùng thì cộng vào lô cũ; số lô viết hoa', () => {
    assert.throws(() => receiveStock({ productId: p, qty: 1, unitCost: 8000 }), /hạn dùng/);
    receiveStock({ productId: p, qty: 2, unitCost: 8000, batchNo: 'A60', expiryDate: today(60) });
    const a = listBatches(p).find((b) => b.batchNo === 'A60')!;
    assert.equal(a.remaining, 12);
    assert.equal(listBatches(p).length, 3);
    // Tồn sản phẩm = tổng các lô (kể cả lô hết hạn)
    assert.equal((getDb().prepare('SELECT stock_qty FROM products WHERE id = ?').get(p) as { stock_qty: number }).stock_qty, 20);
  });

  test('FEFO: trừ lô hết hạn sớm nhất trước, bỏ qua lô đã hết hạn', () => {
    const parts = allocateFefo(p, 7, 'Sữa hộp', 'hộp', 8000);
    const byNo = (id: string | null) => listBatches(p).find((b) => b.id === id)?.batchNo;
    assert.deepEqual(
      parts.map((x) => [byNo(x.batchId), x.qty, x.unitCost]),
      [
        ['B10', 5, 7500],
        ['A60', 2, 8000],
      ],
    );
  });

  test('còn hạn không đủ → báo rõ số lượng đã hết hạn', () => {
    assert.throws(() => allocateFefo(p, 18, 'Sữa hộp', 'hộp', 8000), /chỉ còn 17 hộp còn hạn dùng \(3 hộp đã hết hạn/);
  });

  test('hàng tồn từ trước khi bật quản lý lô vẫn bán được (trừ sau các lô)', () => {
    const q = product(false);
    receiveStock({ productId: q, qty: 4, unitCost: 5000 }); // nhập khi chưa bật lô
    getDb().prepare('UPDATE products SET track_batches = 1 WHERE id = ?').run(q);
    receiveStock({ productId: q, qty: 2, unitCost: 6000, expiryDate: today(5) });
    const parts = allocateFefo(q, 5, 'Bánh', 'gói', 5000);
    assert.deepEqual(
      parts.map((x) => [x.batchId === null ? 'không lô' : 'lô', x.qty]),
      [
        ['lô', 2],
        ['không lô', 3],
      ],
    );
  });

  test('cảnh báo: lô đã hết hạn và sắp hết hạn trong 30 ngày (lô còn hàng)', () => {
    const list = listExpiringBatches(30).filter((b) => b.productId === p);
    assert.deepEqual(
      list.map((b) => [b.batchNo, b.expired, b.remaining]),
      [
        ['C-OLD', true, 3],
        ['B10', false, 5],
      ],
    );
  });

  test('cảnh báo theo số ngày riêng của sản phẩm, không đặt thì theo cài đặt chung của shop', () => {
    const mine = () => listExpiringBatches().filter((b) => b.productId === p).map((b) => [b.batchNo, b.warnDays]);
    // Mặc định shop 30 ngày
    assert.deepEqual(mine(), [['C-OLD', 30], ['B10', 30]]);
    // Sản phẩm đặt riêng 5 ngày → lô còn 10 ngày chưa cảnh báo; lô đã hết hạn vẫn luôn hiện
    getDb().prepare('UPDATE products SET expiry_warn_days = 5 WHERE id = ?').run(p);
    assert.deepEqual(mine(), [['C-OLD', 5]]);
    // Đặt 90 ngày → cả lô còn 60 ngày
    getDb().prepare('UPDATE products SET expiry_warn_days = 90 WHERE id = ?').run(p);
    assert.deepEqual(mine().map(([n]) => n), ['C-OLD', 'B10', 'A60']);
    // Mặc định của shop đổi ở Cài đặt
    getDb().prepare('UPDATE products SET expiry_warn_days = NULL WHERE id = ?').run(p);
    updateSettings({ ...getSettings(), expiryWarnDays: 7 });
    assert.deepEqual(mine(), [['C-OLD', 7]]);
    assert.throws(() => updateSettings({ ...getSettings(), expiryWarnDays: 0 }), /từ 1 đến 365/);
    updateSettings({ ...getSettings(), expiryWarnDays: 30 });
  });

  test('sản phẩm hiện hạn dùng gần nhất của lô còn hàng (bỏ lô đã bán hết)', () => {
    assert.equal(getProduct(p)?.nearestExpiry, today(-1));
    // Bán hết lô cũ (điều chỉnh kho) → hạn gần nhất là lô B10
    const old = listBatches(p).find((b) => b.batchNo === 'C-OLD')!;
    createStockMovement({ productId: p, batchId: old.id, type: 'adjustment', qtyChange: -old.remaining, unitCost: old.costPrice, note: 'Huỷ hàng hết hạn' });
    assert.equal(getProduct(p)?.nearestExpiry, today(10));
    assert.equal(getProduct(product(false))?.nearestExpiry, null);
  });
});
