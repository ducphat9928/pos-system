/**
 * Tem dán ly / món. Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { cupLabelCount, cupLabelsHtml, MAX_CUP_LABELS, orderNumber } from '@shared/cup-label';
import { closeDatabase, openDatabase } from './db/database';
import { getCupLabelSettings, previewCupLabels, updateCupLabelSettings } from './cup-labels';

const size = { width: 40, height: 30 };
const show = { showPrice: true, showShopName: true };
const pages = (html: string) => html.match(/<section class="cup">/g)?.length ?? 0;

describe('Tem dán ly — dựng HTML', () => {
  test('mỗi ly một tem, đánh số n/tổng, số đơn = STT trong ngày', () => {
    const html = cupLabelsHtml(
      {
        orderCode: 'HD261004010012',
        tableName: null,
        shopName: 'Trà Sữa Mây',
        lines: [
          { name: 'Trà sữa', qty: 2, note: 'Ít đá', unitPrice: 30000 },
          { name: 'Cà phê', qty: 1, note: null, unitPrice: 25000 },
        ],
      },
      show,
      size,
    );
    assert.equal(pages(html), 3);
    for (const k of ['1/3', '2/3', '3/3']) assert.ok(html.includes(`>${k}<`), k);
    assert.ok(html.includes('#0012'));
    assert.ok(html.includes('Mang đi'));
    assert.ok(html.includes('Ít đá'));
    assert.ok(html.includes('30.000đ'));
    assert.ok(html.includes('@page { size: 40mm 30mm'));
  });

  test('tên bàn, ẩn giá, chữ nguy hiểm được escape', () => {
    const html = cupLabelsHtml(
      { orderCode: 'HD261004010099', tableName: 'Bàn <5>', lines: [{ name: '<script>x</script>', qty: 1, note: '"a"&b', unitPrice: 1000 }] },
      { showPrice: false, showShopName: false },
      size,
    );
    assert.ok(html.includes('Bàn &lt;5&gt;'));
    assert.ok(!html.includes('<script>x'));
    assert.ok(!html.includes('1.000đ'));
  });

  test('đơn không có món / quá số tem → lỗi', () => {
    assert.throws(() => cupLabelsHtml({ orderCode: 'X', tableName: null, lines: [] }, show, size), /không có món/);
    assert.throws(
      () => cupLabelsHtml({ orderCode: 'X', tableName: null, lines: [{ name: 'A', qty: MAX_CUP_LABELS + 1, note: null, unitPrice: 0 }] }, show, size),
      /tối đa/,
    );
  });

  test('số đơn: mã HD chuẩn lấy 4 số cuối, mã khác giữ nguyên; đếm tem bỏ số âm / lẻ', () => {
    assert.equal(orderNumber('HD261004010012'), '0012');
    assert.equal(orderNumber('IN THỬ'), 'IN THỬ');
    assert.equal(cupLabelCount([{ name: 'a', qty: 2.7, note: null, unitPrice: 0 }, { name: 'b', qty: -1, note: null, unitPrice: 0 }]), 2);
  });
});

describe('Tem dán ly — cài đặt theo máy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pos-cup-test-'));
  before(() => openDatabase(join(dir, 'pos.sqlite')));
  after(() => {
    closeDatabase();
    rmSync(dir, { recursive: true, force: true });
  });

  test('mặc định tắt; lưu lại được; khổ tem sai → lỗi; xem trước theo khổ đang chỉnh', () => {
    assert.equal(getCupLabelSettings().enabled, false);
    const s = updateCupLabelSettings({ enabled: true, onCheckout: true, onKitchen: false, size: '50x30', showPrice: true, showShopName: false });
    assert.deepEqual(getCupLabelSettings(), s);
    assert.throws(() => updateCupLabelSettings({ ...s, size: '99x99' as never }), /Khổ tem/);
    const html = previewCupLabels({ ...s, size: '35x22' });
    assert.ok(html.includes('@page { size: 35mm 22mm'));
    assert.equal(pages(html), 3);
  });
});
