/**
 * Khách hàng thân thiết: tích điểm, đổi điểm, hoàn / thu lại điểm, hạng thẻ, mã thẻ thành viên.
 * Thanh toán qua payDraft (đơn tại bàn) — cùng đường tính tiền với checkout nhưng không cần license.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { cleanLoyalty, formatMemberCode, LOYALTY_DEFAULTS, loyaltyQuote, memberCodeOf } from '@shared/loyalty';
import { closeDatabase, getDb, newSyncMeta, openDatabase } from '../db/database';
import { createCustomer } from './customers';
import { adjustPoints, awardPoints, ensureMemberCodes, findByMemberCode, listMembers, memberSummary, pointBalance, pointHistory } from './loyalty';
import { cancelOrder, confirmPayment, getOrder, payDraft } from './orders';
import { createReturn } from './returns';
import { getSettings, updateSettings } from './settings';
import { ensureDefaultStaff, getCurrentStaffId } from './staff';

const dir = mkdtempSync(join(tmpdir(), 'pos-loyalty-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

let productId = '';
let n = 0;

/** Đơn đang mở (draft) một dòng dịch vụ giá `amount` — để thanh toán bằng payDraft. */
function draft(amount: number): string {
  const db = getDb();
  const o = newSyncMeta();
  db.prepare(
    `INSERT INTO orders (id, created_at, updated_at, version, device_id, code, staff_id, status, subtotal, discount, total, paid_amount)
     VALUES (?, ?, ?, 1, ?, ?, ?, 'draft', ?, 0, ?, 0)`,
  ).run(o.id, o.createdAt, o.updatedAt, o.deviceId, `HD-T${++n}`, getCurrentStaffId(), amount, amount);
  const i = newSyncMeta();
  db.prepare(
    `INSERT INTO order_items (id, created_at, updated_at, version, device_id, order_id, product_id, product_name, qty, unit_price, discount, line_total)
     VALUES (?, ?, ?, 1, ?, ?, ?, 'Cắt tóc', 1, ?, 0, ?)`,
  ).run(i.id, i.createdAt, i.updatedAt, i.deviceId, o.id, productId, amount, amount);
  return o.id;
}

const cash = (orderId: string, customerId: string | null, opts: { discount?: number; redeemPoints?: number } = {}) =>
  payDraft({ orderId, customerId, discount: opts.discount ?? 0, payment: { method: 'cash', received: 10_000_000 }, redeemPoints: opts.redeemPoints });

describe('Khách hàng thân thiết', () => {
  let c = '';
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
    const m = newSyncMeta();
    getDb()
      .prepare(
        `INSERT INTO products (id, created_at, updated_at, version, device_id, sku, name, tracking_mode, cost_price, sale_price, is_service)
         VALUES (?, ?, ?, 1, ?, 'DV-CAT', 'Cắt tóc', 'quantity', 0, 100000, 1)`,
      )
      .run(m.id, m.createdAt, m.updatedAt, m.deviceId);
    productId = m.id;
    c = createCustomer({ name: 'Chị Lan', phone: '0912345678' }).id;
  });

  test('chưa bật tích điểm → thanh toán không cộng điểm, không đổi được điểm', () => {
    const o = draft(200_000);
    assert.throws(() => cash(o, c, { redeemPoints: 10 }), /chưa bật tích điểm/);
    cash(o, c);
    assert.equal(pointBalance(c), 0);
    assert.equal(getOrder(o)?.loyalty, null);
  });

  test('bật tích điểm: mỗi 10.000đ khách trả = 1 điểm, cộng một lần mỗi đơn', () => {
    updateSettings({ ...getSettings(), loyalty: { ...LOYALTY_DEFAULTS, enabled: true } });
    const o = draft(305_000);
    const r = cash(o, c);
    assert.deepEqual(r.loyalty, { earned: 30, redeemed: 0, redeemAmount: 0, balance: 30 });
    assert.equal(awardPoints(o), 0);
    assert.equal(pointBalance(c), 30);
    // Khách lẻ không tích điểm
    cash(draft(100_000), null);
    assert.equal(pointBalance(c), 30);
  });

  test('đổi điểm trừ vào tổng đơn (gộp vào giảm giá), điểm cộng tính trên số tiền khách thực trả', () => {
    const o = draft(100_000);
    const r = cash(o, c, { discount: 5_000, redeemPoints: 20 });
    // 20 điểm × 500đ = 10.000đ
    assert.equal(r.order.discount, 15_000);
    assert.equal(r.order.total, 85_000);
    assert.deepEqual(r.loyalty, { earned: 8, redeemed: 20, redeemAmount: 10_000, balance: 30 - 20 + 8 });
  });

  test('giới hạn đổi điểm: tối thiểu, không quá số đang có, không quá % đơn, phải có khách', () => {
    assert.throws(() => cash(draft(100_000), c, { redeemPoints: 5 }), /tối thiểu 10 điểm/);
    assert.throws(() => cash(draft(100_000), c, { redeemPoints: 19 }), /chỉ có 18 điểm/);
    // 50% của 20.000đ = 10.000đ = 20 điểm → khách có 18 nên được tối đa 18; đơn 30.000 → tối đa 30 điểm theo %
    assert.throws(() => cash(draft(20_000), c, { discount: 5_000, redeemPoints: 18 }), /tối đa 15 điểm/);
    assert.throws(() => cash(draft(100_000), null, { redeemPoints: 10 }), /Chọn khách hàng/);
    assert.equal(pointBalance(c), 18);
  });

  test('chuyển khoản: đổi điểm lúc tạo đơn, huỷ đơn → hoàn điểm; xác nhận tiền → mới cộng điểm', () => {
    updateSettings({ ...getSettings(), bankBin: '970422', bankAccountNo: '0123456789', bankAccountName: 'NGUYEN VAN A' });
    const o1 = draft(100_000);
    const p1 = payDraft({ orderId: o1, customerId: c, discount: 0, payment: { method: 'vietqr' }, redeemPoints: 10 });
    assert.equal(p1.order.status, 'pending_payment');
    assert.equal(pointBalance(c), 8);
    cancelOrder(o1);
    // Huỷ lần hai không hoàn thêm (đơn không còn chờ thanh toán)
    assert.throws(() => cancelOrder(o1), /không ở trạng thái chờ thanh toán/);
    assert.equal(pointBalance(c), 18);

    const o2 = draft(100_000);
    payDraft({ orderId: o2, customerId: c, discount: 0, payment: { method: 'vietqr' } });
    assert.equal(pointBalance(c), 18);
    const done = confirmPayment(o2);
    assert.equal(done.loyalty?.earned, 10);
    assert.equal(pointBalance(c), 28);
  });

  test('trả hàng → thu lại điểm theo tỉ lệ tiền hoàn, không thu quá số đã cộng', () => {
    const o = draft(400_000);
    cash(o, c); // +40
    assert.equal(pointBalance(c), 68);
    const item = getOrder(o)!.items[0]!;
    createReturn({ orderId: o, items: [{ orderItemId: item.id, qty: 1, refundAmount: 100_000 }], refundMethod: 'cash', restock: false });
    assert.equal(pointBalance(c), 58); // 1/4 tiền → 10 điểm
  });

  test('chủ shop điều chỉnh điểm tay (có lý do, không âm)', () => {
    assert.throws(() => adjustPoints(c, 5, ' '), /lý do/);
    assert.throws(() => adjustPoints(c, -1000, 'Sửa nhầm'), /chỉ có 58 điểm/);
    const m = adjustPoints(c, 42, 'Tặng sinh nhật');
    assert.equal(m.points, 100);
    const h = pointHistory(c);
    assert.equal(h[0]!.type, 'adjust');
    assert.equal(h[0]!.note, 'Tặng sinh nhật');
    assert.ok(h.some((e) => e.type === 'cancel' && e.points === 10));
    assert.ok(h.some((e) => e.type === 'return' && e.points === -10));
  });

  test('hạng thẻ theo tổng chi tiêu (đã trừ tiền hoàn) + mức còn thiếu lên hạng', () => {
    const m = memberSummary(c);
    // 200k + 305k + 85k + 100k + 400k − 100k hoàn
    assert.equal(m.totalSpent, 990_000);
    assert.equal(m.orderCount, 5);
    assert.equal(m.tier?.name, 'Thành viên');
    assert.deepEqual(m.nextTier, { name: 'Bạc', remaining: 1_010_000 });
    cash(draft(1_010_000), c);
    assert.equal(memberSummary(c).tier?.name, 'Bạc');
  });

  test('mã thẻ thành viên: cố định theo khách, tìm được khi quét / gõ có dấu cách', () => {
    const code = memberCodeOf(c);
    assert.match(code, /^TV\d{10}$/);
    assert.equal(memberCodeOf(c), code);
    assert.notEqual(memberCodeOf(`${c}x`), code);
    assert.equal(findByMemberCode(formatMemberCode(code).toLowerCase())?.id, c);
    assert.equal(findByMemberCode('TV0000000000'), null);
    // Khách kéo về từ máy bản cũ (chưa có mã) → tự điền
    getDb().prepare('UPDATE customers SET member_code = NULL').run();
    ensureMemberCodes();
    assert.equal(findByMemberCode(code)?.id, c);
    assert.equal(listMembers({ search: code })[0]?.customer.id, c);
    assert.equal(listMembers({ search: '0912' })[0]?.customer.id, c);
  });

  test('cài đặt tích điểm: kiểm số liệu, sắp hạng theo mức chi tiêu', () => {
    assert.throws(() => cleanLoyalty({ earnAmount: 0 }), /1 điểm/);
    assert.throws(() => cleanLoyalty({ tiers: [{ name: 'A', minSpent: 0, discountPercent: 80 }] }), /0% đến 50%/);
    assert.throws(() => cleanLoyalty({ tiers: [{ name: 'A', minSpent: 0, discountPercent: 0 }, { name: 'B', minSpent: 0, discountPercent: 1 }] }), /trùng/);
    const s = cleanLoyalty({ tiers: [{ name: 'Vàng', minSpent: 5, discountPercent: 5 }, { name: 'Mới', minSpent: 0, discountPercent: 0 }] });
    assert.deepEqual(s.tiers.map((t) => t.name), ['Mới', 'Vàng']);
  });

  test('báo giá màn thanh toán: ưu đãi hạng % trên tạm tính, điểm tối đa theo % phần còn phải trả', () => {
    const s = { ...LOYALTY_DEFAULTS, enabled: true };
    const q = loyaltyQuote(200_000, 10_000, { points: 1000, tier: { name: 'Vàng', minSpent: 0, discountPercent: 5 } }, s, 9999);
    assert.equal(q.tierDiscount, 10_000);
    assert.equal(q.payable, 180_000);
    assert.equal(q.maxPoints, 180); // 50% × 180.000 / 500
    assert.equal(q.redeemPoints, 180);
    // Ít điểm hơn mức tối thiểu → không đổi được
    assert.equal(loyaltyQuote(200_000, 0, { points: 5, tier: null }, s, 5).maxPoints, 0);
  });
});
