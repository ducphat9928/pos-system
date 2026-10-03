/**
 * Tem mã vạch (bước Q). Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from './db/database';
import { barcodeSvg, isEan13, labelsHtml } from './labels';

const dir = mkdtempSync(join(tmpdir(), 'pos-label-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

function product(sku: string, name: string, barcode: string | null): string {
  const m = newSyncMeta();
  getDb()
    .prepare(`INSERT INTO products (id, created_at, updated_at, version, device_id, sku, barcode, name, tracking_mode, sale_price) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 'quantity', 450000)`)
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, sku, barcode, name);
  return m.id;
}

const settings = { printerName: '', size: '40x30' as const, showPrice: true, showShopName: true };

describe('Tem mã vạch', () => {
  before(() => openDatabase(join(dir, 'pos.sqlite')));

  test('EAN-13: kiểm chữ số kiểm tra', () => {
    assert.equal(isEan13('8934588012112'), true);
    assert.equal(isEan13('8934588012113'), false);
    assert.equal(isEan13('RAM-8G'), false);
  });

  test('sinh SVG: EAN-13 và Code 128 (SKU có chữ, dấu gạch)', () => {
    assert.match(barcodeSvg('8934588012112') ?? '', /^<svg/);
    assert.match(barcodeSvg('RAM-8G') ?? '', /^<svg/);
    // Code 128 không mã hoá được ký tự ngoài ASCII → không vỡ, chỉ in chữ
    assert.equal(barcodeSvg('Ổ CỨNG'), null);
  });

  test('HTML tem: đúng số tem, khổ trang, giá, tên được escape', () => {
    const a = product('RAM-8G', 'RAM <b>8GB</b>', null);
    const b = product('SUA', 'Sữa TH', '8934588012112');
    const html = labelsHtml(
      [
        { productId: a, copies: 3 },
        { productId: b, copies: 2 },
      ],
      settings,
    );
    assert.equal(html.match(/<section class="label">/g)?.length, 5);
    assert.match(html, /@page \{ size: 40mm 30mm/);
    assert.match(html, /450\.000đ/);
    assert.match(html, /RAM &lt;b&gt;8GB&lt;\/b&gt;/);
    assert.match(html, /8934588012112/);
    assert.throws(() => labelsHtml([{ productId: a, copies: 0 }], settings), /từ 1 đến/);
    assert.throws(() => labelsHtml([{ productId: a, copies: 400 }, { productId: b, copies: 200 }], settings), /tối đa 500/);
  });
});
