/**
 * Danh mục + tuỳ chọn món (size, topping…). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { defaultSelection, groupsForProduct, selectionError, selectionToOptions, type OptionGroup } from '@pos/shared-types';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { createCategory, listCategories, listCategoriesWithCounts, removeCategory, renameCategory, reorderCategories } from './categories';
import { listOptionGroups, removeOptionGroup, reorderOptionGroups, saveOptionGroup } from './option-groups';
import { getOrder, payDraft } from './orders';
import { ensureDefaultStaff } from './staff';
import { addTableItems, createTables, listTables, markSent, unsentLines, updateTableItem } from './tables';

const dir = mkdtempSync(join(tmpdir(), 'pos-options-test-'));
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

const opt = (id: string, name: string, price = 0, isDefault = false) => ({ id, name, price, isDefault });

describe('Danh mục và tuỳ chọn món', () => {
  let milkTea = ''; // danh mục Trà sữa
  let coffee = ''; // danh mục Cà phê
  let tsTranChau = '';
  let cfDen = '';
  let size: OptionGroup;
  let topping: OptionGroup;

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
  });

  test('danh mục: thêm xếp cuối, trùng tên bị từ chối, đổi tên, sắp xếp lại', () => {
    milkTea = createCategory({ name: 'Trà sữa', parentId: null }).id;
    coffee = createCategory({ name: 'Cà phê', parentId: null }).id;
    assert.throws(() => createCategory({ name: ' trà sữa ', parentId: null }), /Đã có danh mục/);
    assert.deepEqual(listCategories().map((c) => c.name), ['Trà sữa', 'Cà phê']);
    renameCategory(coffee, 'Cà phê pha máy');
    assert.throws(() => renameCategory(coffee, 'Trà sữa'), /Đã có danh mục/);
    reorderCategories([coffee, milkTea]);
    assert.deepEqual(listCategories().map((c) => c.name), ['Cà phê pha máy', 'Trà sữa']);

    tsTranChau = insert('products', { sku: 'TS1', name: 'Trà sữa trân châu', tracking_mode: 'quantity', is_service: 1, sale_price: 30_000, category_id: milkTea });
    cfDen = insert('products', { sku: 'CF1', name: 'Cà phê đen', tracking_mode: 'quantity', is_service: 1, sale_price: 20_000, category_id: coffee });
    assert.equal(listCategoriesWithCounts().find((c) => c.id === milkTea)?.productCount, 1);
  });

  test('nhóm tuỳ chọn: kiểm dữ liệu, lưu, áp theo danh mục / từng món', () => {
    assert.throws(() => saveOptionGroup(null, { name: 'Size', required: true, multiple: false, maxSelect: 0, options: [], categoryIds: [], productIds: [], isActive: true }), /ít nhất một/);
    assert.throws(
      () =>
        saveOptionGroup(null, {
          name: 'Size',
          required: true,
          multiple: false,
          maxSelect: 0,
          options: [opt('m', 'M', 0, true), opt('l', 'L', 6_000, true)],
          categoryIds: [],
          productIds: [],
          isActive: true,
        }),
      /một lựa chọn mặc định/,
    );
    size = saveOptionGroup(null, {
      name: 'Size',
      required: true,
      multiple: false,
      maxSelect: 0,
      options: [opt('m', 'Size M', 0, true), opt('l', 'Size L', 6_000)],
      categoryIds: [milkTea],
      productIds: [],
      isActive: true,
    });
    topping = saveOptionGroup(null, {
      name: 'Topping',
      required: false,
      multiple: true,
      maxSelect: 2,
      options: [opt('tc', 'Trân châu', 5_000), opt('th', 'Thạch', 5_000), opt('pd', 'Pudding', 7_000)],
      categoryIds: [milkTea],
      productIds: [cfDen],
      isActive: true,
    });
    assert.throws(() => saveOptionGroup(null, { ...topping, name: 'topping' }), /Đã có nhóm/);

    const groups = listOptionGroups();
    assert.deepEqual(groups.map((g) => g.name), ['Size', 'Topping']);
    assert.deepEqual(groupsForProduct(groups, { id: tsTranChau, categoryId: milkTea }).map((g) => g.name), ['Size', 'Topping']);
    assert.deepEqual(groupsForProduct(groups, { id: cfDen, categoryId: coffee }).map((g) => g.name), ['Topping']);

    // Luật chọn
    const sel = defaultSelection(groups);
    assert.deepEqual(sel[size.id], ['m']);
    assert.equal(selectionError(groups, { ...sel, [size.id]: [] }), 'Chọn size');
    assert.match(selectionError(groups, { ...sel, [topping.id]: ['tc', 'th', 'pd'] }) ?? '', /tối đa 2/);
    assert.deepEqual(selectionToOptions(groups, { [size.id]: ['l'], [topping.id]: ['pd', 'tc'] }), [
      { group: 'Size', name: 'Size L', price: 6_000 },
      { group: 'Topping', name: 'Trân châu', price: 5_000 },
      { group: 'Topping', name: 'Pudding', price: 7_000 },
    ]);

    reorderOptionGroups([topping.id, size.id]);
    assert.deepEqual(listOptionGroups().map((g) => g.name), ['Topping', 'Size']);
  });

  test('gọi món tại bàn có tuỳ chọn: giá cộng thêm, gộp đúng dòng, phiếu bếp in tuỳ chọn, thanh toán giữ tuỳ chọn', () => {
    createTables(['Bàn 1'], null);
    const t1 = listTables().find((t) => t.name === 'Bàn 1')!.id;
    const L_TC = [
      { group: 'Size', name: 'Size L', price: 6_000 },
      { group: 'Topping', name: 'Trân châu', price: 5_000 },
    ];
    addTableItems(t1, [{ productId: tsTranChau, qty: 1, options: L_TC }]);
    addTableItems(t1, [{ productId: tsTranChau, qty: 1, options: L_TC }]); // cùng tuỳ chọn → cộng dồn
    let d = addTableItems(t1, [{ productId: tsTranChau, qty: 1, options: [{ group: 'Size', name: 'Size M', price: 0 }] }]);
    assert.equal(d.items.length, 2);
    const big = d.items.find((i) => i.options.length === 2)!;
    assert.equal(big.qty, 2);
    assert.equal(big.unitPrice, 41_000);
    assert.equal(big.lineTotal, 82_000);
    assert.equal(d.order.total, 82_000 + 30_000);

    assert.throws(() => addTableItems(t1, [{ productId: tsTranChau, qty: 1, options: [{ group: 'Size', name: '', price: 0 }] }]), /không hợp lệ/);

    const k = unsentLines(d.order.id);
    assert.equal(k.lines.find((l) => l.qty === 2)?.options, 'Size L, Trân châu');
    markSent(k.ids);
    // Gọi thêm món đã gửi bếp → dòng mới giữ nguyên tuỳ chọn
    d = updateTableItem(big.id, { qty: 3 }).detail!;
    const extra = d.items.find((i) => i.kitchenSentAt === null)!;
    assert.deepEqual(extra.options, L_TC);
    assert.equal(extra.unitPrice, 41_000);
    // Giảm món đã gửi → phiếu huỷ có tuỳ chọn
    const { cancelled } = updateTableItem(big.id, { qty: 1 });
    assert.equal(cancelled[0]?.options, 'Size L, Trân châu');

    const paid = payDraft({ orderId: d.order.id, customerId: null, discount: 0, payment: { method: 'cash', received: 500_000 } });
    assert.equal(paid.order.status, 'paid');
    assert.deepEqual(getOrder(paid.order.id)!.items.find((i) => i.id === extra.id)?.options, L_TC);
  });

  test('xoá danh mục: món thành chưa phân loại, nhóm tuỳ chọn thôi gắn; xoá nhóm', () => {
    removeCategory(milkTea);
    assert.equal(listCategories().some((c) => c.id === milkTea), false);
    const p = getDb().prepare('SELECT category_id FROM products WHERE id = ?').get(tsTranChau) as { category_id: string | null };
    assert.equal(p.category_id, null);
    assert.deepEqual(listOptionGroups().find((g) => g.id === size.id)?.categoryIds, []);
    removeOptionGroup(size.id);
    assert.deepEqual(listOptionGroups().map((g) => g.name), ['Topping']);
    assert.throws(() => removeOptionGroup(size.id), /Không tìm thấy/);
  });

  test('danh mục bị gộp khi đồng bộ: nhóm tuỳ chọn trỏ sang danh mục gốc', () => {
    const a = createCategory({ name: 'Trà trái cây', parentId: null }).id;
    const b = createCategory({ name: 'Trà trái cây (máy 2)', parentId: null }).id;
    saveOptionGroup(topping.id, { ...topping, categoryIds: [b] });
    getDb().prepare("INSERT INTO sync_aliases (entity, from_id, to_id, label, merged_at) VALUES ('categories', ?, ?, NULL, '2026-10-10')").run(b, a);
    assert.deepEqual(listOptionGroups().find((g) => g.id === topping.id)?.categoryIds, [a]);
  });
});
