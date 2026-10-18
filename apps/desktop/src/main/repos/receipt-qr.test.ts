/**
 * Mã QR chuyển khoản cuối hoá đơn + tự chốt phiếu tạm tính khi khách chuyển đủ. Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { cleanReceiptShow, receiptHtml, receiptQr, RECEIPT_SHOW_DEFAULTS } from '@shared/receipt';
import { getPrinterSettings, updatePrinterSettings } from '../printing';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { getOrder, payDraftByTransfer } from './orders';
import { getSettings, updateSettings } from './settings';
import { ensureDefaultStaff } from './staff';
import { addTableItems, createTables, listTables } from './tables';

const dir = mkdtempSync(join(tmpdir(), 'pos-receipt-qr-test-'));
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

describe('QR chuyển khoản trên hoá đơn', () => {
  let tea = '';
  let t1 = '';
  let draftId = '';

  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    tea = insert('products', { sku: 'TS', name: 'Trà sữa', tracking_mode: 'quantity', is_service: 1, sale_price: 30_000 });
    createTables(['Bàn 1'], null);
    t1 = listTables()[0]!.id;
  });

  test('chọn nội dung QR theo cài đặt và trạng thái đơn; QR in ở cuối hoá đơn', () => {
    const draft = addTableItems(t1, [{ productId: tea, qty: 2 }]);
    draftId = draft.order.id;
    assert.equal(receiptQr(draft, getSettings(), 'unpaid'), null, 'chưa có tài khoản thì không in');

    updateSettings({ ...getSettings(), bankBin: '970436', bankAccountNo: '0123456789', bankAccountName: 'QUAN TRA SUA' });
    const shop = getSettings();
    const unpaid = receiptQr(draft, shop, 'unpaid')!;
    assert.ok(unpaid.startsWith('000201010212'), 'phiếu tạm tính: QR động');
    assert.ok(unpaid.includes('540560000'), 'kèm số tiền 60.000');
    assert.ok(unpaid.includes(draft.order.code), 'kèm mã đơn làm nội dung');
    assert.equal(receiptQr(draft, shop, 'off'), null);

    const paid = { ...draft, order: { ...draft.order, status: 'paid' as const, paidAmount: draft.order.total } };
    assert.equal(receiptQr(paid, shop, 'unpaid'), null, 'đã thanh toán: mặc định không in');
    const staticQr = receiptQr(paid, shop, 'always')!;
    assert.ok(staticQr.startsWith('000201010211'), 'đã thanh toán: QR tĩnh, không kèm số tiền');
    assert.ok(!staticQr.includes(draft.order.code));
    assert.equal(receiptQr({ ...paid, order: { ...paid.order, status: 'cancelled' } }, shop, 'always'), null);

    const html = receiptHtml(draft, shop, { paperWidth: 80, qrDataUrl: 'data:image/png;base64,AAAA' });
    assert.ok(html.indexOf('alt="VietQR"') > html.indexOf('TỔNG CỘNG'), 'QR nằm sau tổng cộng');
    const paidHtml = receiptHtml(paid, shop, { paperWidth: 80, qrDataUrl: 'data:image/png;base64,AAAA' });
    assert.match(paidHtml, /Quét mã để chuyển khoản cho quán/);
    assert.match(paidHtml, /QUAN TRA SUA/);
  });

  test('dòng wifi / mật khẩu: để trống ở Cài đặt thì không in', () => {
    const detail = getOrder(draftId)!;
    const html = (wifiName: string, wifiPassword: string) => receiptHtml(detail, { ...getSettings(), wifiName, wifiPassword }, { paperWidth: 80 });
    assert.doesNotMatch(html('', ''), /Wifi|Mật khẩu/);
    assert.match(html('TraSuaMoHang', 'Ab12345678'), /Wifi: <b>TraSuaMoHang<\/b>[\s\S]*Mật khẩu: <b>Ab12345678<\/b>/);
    assert.doesNotMatch(html('TraSuaMoHang', ''), /Mật khẩu/);
    assert.doesNotMatch(html('', 'Ab12345678'), /Wifi:/);
    const saved = updateSettings({ ...getSettings(), wifiName: ' TraSuaMoHang ', wifiPassword: ' Ab12345678 ' });
    assert.deepEqual([saved.wifiName, saved.wifiPassword], ['TraSuaMoHang', 'Ab12345678']);
  });

  test('ghi chú nhanh: mặc định trống (chủ shop tự tạo), bỏ trống / trùng / dấu phẩy', () => {
    assert.deepEqual(getSettings().quickNotes, []);
    const saved = updateSettings({ ...getSettings(), quickNotes: [' Ít đá ', '', 'ít đá', 'Sơn gel, đính đá', 'Không hành'] });
    assert.deepEqual(saved.quickNotes, ['Ít đá', 'Sơn gel đính đá', 'Không hành']);
    assert.deepEqual(getSettings().quickNotes, saved.quickNotes);
    updateSettings({ ...getSettings(), quickNotes: [] });
  });

  test('chủ shop bỏ chọn thông tin nào thì hoá đơn không in thông tin đó; cài đặt lưu theo máy', () => {
    const detail = getOrder(draftId)!;
    const shop = { ...getSettings(), shopName: 'Quán Test', address: '1 Lê Lợi', phone: '0901234567', wifiName: 'QuanTest', receiptFooter: 'Hẹn gặp lại!' };
    const full = receiptHtml(detail, shop, { paperWidth: 80, cash: { received: 100_000, change: 40_000 } });
    for (const t of ['Quán Test', '1 Lê Lợi', 'ĐT: 0901234567', 'Bàn 1', 'Thời gian', 'Khách hàng', 'Khách đưa', 'Wifi:', 'Hẹn gặp lại!']) assert.ok(full.includes(t), `mặc định in ${t}`);

    const off = Object.fromEntries(Object.keys(RECEIPT_SHOW_DEFAULTS).map((k) => [k, false]));
    const bare = receiptHtml(detail, shop, { paperWidth: 80, cash: { received: 100_000, change: 40_000 }, show: off });
    for (const t of ['Quán Test', '1 Lê Lợi', '0901234567', 'Bàn 1', 'Thời gian', 'Khách hàng', 'Khách đưa', 'Wifi:', 'Hẹn gặp lại!']) assert.ok(!bare.includes(t), `tắt thì không in ${t}`);
    for (const t of ['HOÁ ĐƠN BÁN HÀNG', detail.order.code, 'Trà sữa', 'TỔNG CỘNG']) assert.ok(bare.includes(t), `luôn in ${t}`);
    assert.ok(!bare.includes('class="kv"><tr><td>Bàn'), 'tắt hết khối thông tin đơn thì không còn bảng trống');

    // Chỉ tắt thu ngân: phần khác vẫn in
    const noStaff = receiptHtml(detail, shop, { paperWidth: 80, show: { staff: false } });
    assert.ok(!noStaff.includes('Thu ngân') && noStaff.includes('Khách hàng'));

    // Lưu theo máy: dữ liệu lạ bị bỏ, thiếu khoá = in
    assert.deepEqual(cleanReceiptShow({ staff: false, wifi: 'x', hack: true }), { ...RECEIPT_SHOW_DEFAULTS, staff: false });
    const saved = updatePrinterSettings({ ...getPrinterSettings(), receiptShow: { ...RECEIPT_SHOW_DEFAULTS, customer: false } });
    assert.equal(saved.receiptShow.customer, false);
    assert.equal(getPrinterSettings().receiptShow.customer, false);
    assert.equal(getPrinterSettings().receiptShow.shopName, true);
  });

  test('khách chuyển thiếu theo phiếu tạm tính → không tự chốt', () => {
    assert.equal(payDraftByTransfer(draftId, 50_000, 'bank:1'), null);
    assert.equal(getOrder(draftId)!.order.status, 'draft');
  });

  test('khách chuyển đủ theo phiếu tạm tính → đơn đã thanh toán, bàn trống lại', () => {
    const paid = payDraftByTransfer(draftId, 60_000, 'bank:2')!;
    assert.equal(paid.order.status, 'paid');
    assert.equal(paid.order.paidAmount, 60_000);
    assert.equal(paid.payments.find((p) => p.status === 'confirmed')?.method, 'vietqr');
    const open = getDb().prepare("SELECT 1 FROM orders WHERE table_id = ? AND status IN ('draft', 'pending_payment') AND deleted_at IS NULL").get(t1);
    assert.equal(open, undefined, 'bàn trống lại');
    assert.equal(payDraftByTransfer(draftId, 60_000, 'bank:3'), null, 'đã chốt rồi thì bỏ qua');
  });
});
