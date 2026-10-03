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
});
