/**
 * Cảnh báo nhập hàng: sản phẩm có tồn ≤ mức cảnh báo, kèm tốc độ bán 30 ngày và gợi ý số lượng nhập.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase, transaction } from '../db/database';
import { receiveStock } from './receiving';
import { createStockMovement, listLowStock } from './stock';

const dir = mkdtempSync(join(tmpdir(), 'pos-lowstock-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

function product(name: string, minStock: number, opts: { service?: boolean; active?: boolean } = {}): string {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, min_stock_qty, is_service, is_active)
       VALUES (?, ?, ?, 1, ?, ?, ?, 'quantity', ?, ?, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, `SKU-${m.id.slice(0, 8)}`, name, minStock, opts.service ? 1 : 0, opts.active === false ? 0 : 1);
  return m.id;
}

function sell(productId: string, qty: number): void {
  transaction(() => createStockMovement({ productId, type: 'sale', qtyChange: -qty, unitCost: 0 }));
}

describe('Cảnh báo nhập hàng', () => {
  const ids: Record<string, string> = {};
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ids.fast = product('Nước suối', 10);
    receiveStock({ productId: ids.fast, qty: 38, unitCost: 3000 });
    sell(ids.fast, 30); // 30 cái / 30 ngày = 1 cái/ngày, còn 8
    ids.out = product('Mì gói', 5);
    receiveStock({ productId: ids.out, qty: 2, unitCost: 3000 });
    sell(ids.out, 2); // hết hàng
    ids.slow = product('Bút bi', 3); // chưa nhập, chưa bán → tồn 0
    ids.ok = product('Khăn giấy', 5);
    receiveStock({ productId: ids.ok, qty: 20, unitCost: 3000 });
    ids.service = product('Rửa xe', 0, { service: true });
    ids.inactive = product('Ngừng bán', 5, { active: false });
  });

  test('chỉ lấy hàng đang bán, không phải dịch vụ, tồn ≤ mức cảnh báo; hết hàng lên trước', () => {
    const list = listLowStock();
    const names = list.map((x) => x.productName);
    assert.ok(!names.includes('Khăn giấy'));
    assert.ok(!names.includes('Rửa xe'));
    assert.ok(!names.includes('Ngừng bán'));
    // Hết hàng trước (bán chạy hơn = daysLeft 0 trước null), rồi tới sắp hết
    assert.deepEqual(names, ['Mì gói', 'Bút bi', 'Nước suối']);
  });

  test('ước số ngày còn đủ bán và gợi ý số lượng nhập', () => {
    const fast = listLowStock().find((x) => x.productId === ids.fast)!;
    assert.equal(fast.stockQty, 8);
    assert.equal(fast.sold30d, 30);
    assert.equal(fast.daysLeft, 8);
    // max(2×10, 14 ngày × 1/ngày) − 8 = 12
    assert.equal(fast.suggestedQty, 12);

    const slow = listLowStock().find((x) => x.productId === ids.slow)!;
    assert.equal(slow.daysLeft, null);
    assert.equal(slow.suggestedQty, 6);
  });

  test('hàng trả lại được trừ khỏi số đã bán', () => {
    transaction(() => createStockMovement({ productId: ids.fast, type: 'return', qtyChange: 6, unitCost: 0 }));
    const fast = listLowStock().find((x) => x.productId === ids.fast);
    // Tồn 14 > 10 → không còn cảnh báo
    assert.equal(fast, undefined);
  });
});
