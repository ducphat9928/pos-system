/**
 * Voucher / mã giảm giá: phát hành, kiểm mã, áp khi thanh toán (cùng ưu đãi hạng + đổi điểm), lượt dùng, huỷ đơn.
 * Thanh toán qua payDraft (đơn tại bàn) — cùng đường tính tiền với checkout nhưng không cần license.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { LOYALTY_DEFAULTS } from '@shared/loyalty';
import { localDay, voucherDiscount, type VoucherInput } from '@shared/vouchers';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { createCustomer } from './customers';
import { adjustPoints } from './loyalty';
import { cancelOrder, getOrder, payDraft } from './orders';
import { getSettings, updateSettings } from './settings';
import { ensureDefaultStaff, getCurrentStaffId } from './staff';
import { checkVoucher, issueVouchers, listVouchers, removeVoucher, saveVoucher } from './vouchers';

const dir = mkdtempSync(join(tmpdir(), 'pos-voucher-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

let productId = '';
let n = 0;

function draft(amount: number, tableId: string | null = null): string {
  const db = getDb();
  const o = newSyncMeta();
  db.prepare(
    `INSERT INTO orders (id, created_at, updated_at, version, device_id, code, staff_id, status, subtotal, discount, total, paid_amount, table_id)
     VALUES (?, ?, ?, 1, ?, ?, ?, 'draft', ?, 0, ?, 0, ?)`,
  ).run(o.id, o.createdAt, o.updatedAt, o.deviceId, `HD-V${++n}`, getCurrentStaffId(), amount, amount, tableId);
  const i = newSyncMeta();
  db.prepare(
    `INSERT INTO order_items (id, created_at, updated_at, version, device_id, order_id, product_id, product_name, qty, unit_price, discount, line_total)
     VALUES (?, ?, ?, 1, ?, ?, ?, 'Gội đầu', 1, ?, 0, ?)`,
  ).run(i.id, i.createdAt, i.updatedAt, i.deviceId, o.id, productId, amount, amount);
  return o.id;
}

const pay = (orderId: string, opts: { customerId?: string | null; discount?: number; voucherCode?: string; redeemPoints?: number; method?: 'cash' | 'vietqr' } = {}) =>
  payDraft({
    orderId,
    customerId: opts.customerId ?? null,
    discount: opts.discount ?? 0,
    payment: opts.method === 'vietqr' ? { method: 'vietqr' } : { method: 'cash', received: 10_000_000 },
    voucherCode: opts.voucherCode,
    redeemPoints: opts.redeemPoints,
  });

const base: Omit<VoucherInput, 'code'> = {
  name: 'Khai trương',
  kind: 'percent',
  value: 10,
  maxDiscount: 20_000,
  minOrder: 100_000,
  startsOn: null,
  endsOn: null,
  usageLimit: 2,
  customerId: null,
  isActive: true,
};

describe('Voucher', () => {
  let lan = '';
  let minh = '';
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    const m = newSyncMeta();
    getDb()
      .prepare(
        `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, cost_price, sale_price, is_service)
         VALUES (?, ?, ?, 1, ?, 'DV-GOI', 'Gội đầu', 'quantity', 0, 100000, 1)`,
      )
      .run(m.id, m.createdAt, m.updatedAt, m.deviceId);
    productId = m.id;
    lan = createCustomer({ name: 'Chị Lan', phone: '0912345678' }).id;
    minh = createCustomer({ name: 'Anh Minh', phone: '0987654321' }).id;
    updateSettings({ ...getSettings(), bankBin: '970422', bankAccountNo: '0123456789', bankAccountName: 'NGUYEN VAN A' });
  });

  test('tính tiền giảm: % có trần, số tiền cố định, không vượt số phải trả, đơn tối thiểu', () => {
    assert.equal(voucherDiscount({ kind: 'percent', value: 10, maxDiscount: 20_000, minOrder: 0 }, 150_000, 150_000), 15_000);
    assert.equal(voucherDiscount({ kind: 'percent', value: 10, maxDiscount: 20_000, minOrder: 0 }, 500_000, 500_000), 20_000);
    assert.equal(voucherDiscount({ kind: 'amount', value: 50_000, maxDiscount: 0, minOrder: 0 }, 30_000, 30_000), 30_000);
    assert.equal(voucherDiscount({ kind: 'amount', value: 50_000, maxDiscount: 0, minOrder: 100_000 }, 90_000, 90_000), 0);
  });

  test('mã chung: áp khi thanh toán, đếm lượt dùng, hết lượt thì báo', () => {
    const [v] = issueVouchers({ ...base, mode: 'single', code: ' khai truong ' });
    assert.equal(v!.code, 'KHAITRUONG');
    assert.throws(() => issueVouchers({ ...base, mode: 'single', code: 'KHAITRUONG' }), /đã có/);
    assert.throws(() => checkVoucher('KHAITRUONG', null, 90_000), /đơn từ 100\.000đ/);
    assert.throws(() => checkVoucher('KHONGCO', null, 90_000), /Không có mã/);

    const r = pay(draft(150_000), { voucherCode: 'khaitruong' });
    assert.equal(r.order.discount, 15_000);
    assert.equal(r.order.total, 135_000);
    assert.deepEqual(r.voucher, { code: 'KHAITRUONG', name: 'Khai trương', amount: 15_000 });
    pay(draft(500_000), { voucherCode: 'KHAITRUONG' });
    assert.equal(listVouchers({ search: 'khai' })[0]!.usedCount, 2);
    assert.equal(listVouchers({ search: 'khai' })[0]!.status, 'used_up');
    assert.throws(() => pay(draft(150_000), { voucherCode: 'KHAITRUONG' }), /hết lượt/);
  });

  test('chờ chuyển khoản giữ lượt; huỷ đơn trả lại lượt; bàn quay lại phục vụ thì gỡ voucher', () => {
    const [v] = issueVouchers({ ...base, mode: 'single', code: 'MOT-LAN', kind: 'amount', value: 30_000, maxDiscount: 0, minOrder: 0, usageLimit: 1 });
    const o1 = draft(100_000);
    pay(o1, { voucherCode: 'MOT-LAN', method: 'vietqr' });
    assert.throws(() => checkVoucher('MOT-LAN', null, 100_000), /hết lượt/);
    cancelOrder(o1);
    assert.equal(checkVoucher('MOT-LAN', null, 100_000).id, v!.id);

    const t = newSyncMeta();
    getDb().prepare('INSERT INTO dining_tables (id, created_at, updated_at, version, device_id, name) VALUES (?, ?, ?, 1, ?, ?)').run(t.id, t.createdAt, t.updatedAt, t.deviceId, 'Bàn 1');
    const o2 = draft(100_000, t.id);
    pay(o2, { voucherCode: 'MOT-LAN', method: 'vietqr' });
    cancelOrder(o2);
    const back = getOrder(o2)!;
    assert.equal(back.order.status, 'draft');
    assert.equal(back.voucher, null);
    // Thanh toán lại bàn đó bằng chính mã này vẫn được
    assert.equal(pay(o2, { voucherCode: 'MOT-LAN' }).order.total, 70_000);
  });

  test('thứ tự trừ: giảm tay → voucher → đổi điểm (điểm tối đa theo phần còn lại sau voucher)', () => {
    updateSettings({ ...getSettings(), loyalty: { ...LOYALTY_DEFAULTS, enabled: true } });
    adjustPoints(lan, 1000, 'Tặng');
    issueVouchers({ ...base, mode: 'single', code: 'GIAM50K', kind: 'amount', value: 50_000, maxDiscount: 0, minOrder: 0, usageLimit: 0 });
    // 200k − 20k tay = 180k → voucher 50k → còn 130k → đổi tối đa 50% = 65k = 130 điểm
    assert.throws(() => pay(draft(200_000), { customerId: lan, discount: 20_000, voucherCode: 'GIAM50K', redeemPoints: 131 }), /tối đa 130 điểm/);
    const r = pay(draft(200_000), { customerId: lan, discount: 20_000, voucherCode: 'GIAM50K', redeemPoints: 130 });
    assert.equal(r.order.discount, 20_000 + 50_000 + 65_000);
    assert.equal(r.order.total, 65_000);
    assert.equal(r.voucher?.amount, 50_000);
    assert.equal(r.loyalty?.redeemAmount, 65_000);
  });

  test('phát hành nhiều mã dùng một lần (tiền tố, cùng đợt) và tặng riêng từng khách', () => {
    const many = issueVouchers({ ...base, mode: 'many', count: 5, prefix: 'tết', usageLimit: 0 });
    assert.equal(many.length, 5);
    assert.equal(new Set(many.map((v) => v.code)).size, 5);
    assert.ok(many.every((v) => /^TET-[A-Z2-9]{6}$/.test(v.code) && v.usageLimit === 1 && v.batch === many[0]!.batch));
    assert.equal(listVouchers({ batch: many[0]!.batch! }).length, 5);

    const gifts = issueVouchers({ ...base, mode: 'customers', customerIds: [lan, minh, lan], prefix: 'SN', minOrder: 0 });
    assert.equal(gifts.length, 2);
    const forMinh = gifts.find((v) => v.customerId === minh)!;
    assert.equal(forMinh.customerName, 'Anh Minh');
    assert.throws(() => checkVoucher(forMinh.code, lan, 200_000), /chỉ dành cho khách Anh Minh/);
    assert.throws(() => checkVoucher(forMinh.code, null, 200_000), /chỉ dành cho khách/);
    assert.equal(checkVoucher(forMinh.code, minh, 200_000).id, forMinh.id);
  });

  test('hạn dùng, tắt mã, sửa / xoá voucher', () => {
    const today = localDay();
    const [old] = issueVouchers({ ...base, mode: 'single', code: 'CU-2020', endsOn: '2020-01-31' });
    assert.throws(() => checkVoucher('CU-2020', null, 200_000), /hết hạn \(31\/01\/2020\)/);
    issueVouchers({ ...base, mode: 'single', code: 'SAP-TOI', startsOn: '2999-01-01' });
    assert.throws(() => checkVoucher('SAP-TOI', null, 200_000), /áp dụng từ 01\/01\/2999/);
    assert.throws(() => issueVouchers({ ...base, mode: 'single', code: 'X1', startsOn: today, endsOn: '2020-01-01' }), /sau ngày bắt đầu/);

    const off = saveVoucher(old!.id, { ...base, code: 'CU-2020', endsOn: null, isActive: false });
    assert.equal(off.status, 'disabled');
    assert.throws(() => checkVoucher('CU-2020', null, 200_000), /ngừng áp dụng/);

    // Đã có người dùng: không đổi mức giảm, không xoá được
    const used = listVouchers({ search: 'KHAITRUONG' })[0]!;
    assert.throws(() => saveVoucher(used.id, { ...base, code: 'KHAITRUONG', value: 50 }), /không đổi mã \/ mức giảm/);
    assert.equal(saveVoucher(used.id, { ...base, code: 'KHAITRUONG', usageLimit: 5 }).status, 'active');
    assert.throws(() => removeVoucher(used.id), /tắt thay vì xoá/);
    removeVoucher(old!.id);
    assert.equal(listVouchers({ search: 'CU-2020' }).some((v) => v.code === 'CU-2020'), false);
  });
});
