/**
 * Kiểm thử tích hợp với Postgres thật (cần đã chạy pnpm db:setup && pnpm db:seed).
 * Dữ liệu thử dùng mã shop bắt đầu bằng ZZT và được xoá khi xong.
 */
import './testing/env.js';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, verify as cryptoVerify } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { createApp } from './app.js';
import { classifyDescription } from './bank/match.js';
import { parseBankNotification } from './bank/notify-parse.js';
import { closeBankAddonMonth, createDueBankBills } from './bank/billing.js';
import { runArchiveJob, warnUpcomingPurges } from './billing/archive.js';
import { computeLockFrom, updateTenantStatuses } from './billing/expiration.js';
import { createDueRenewals } from './billing/service.js';
import { lunarToSolar, vnHolidays } from './billing/vn-holidays.js';
import { config } from './config.js';
import { pool, superuserClient, withAdmin, withTenant } from './db/pool.js';
import { enqueueNotification, sendQueued, setNotifyHttp, toZnsPhone } from './notify/index.js';
import { setFcmAccount, setFcmHttp } from './notify/fcm.js';
import { toSmsText } from './notify/sms.js';
import { attachRealtime, type Realtime } from './realtime/index.js';
import { setZaloHttp } from './modules/zalo-login.js';
import { authRateLimit, publicRateLimit, setPosRateLimit } from './http/rate-limit.js';
import { gzipSync } from 'node:zlib';
import WebSocket from 'ws';

let base = '';
let token = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let realtime: Realtime;

async function api(method: string, path: string, body?: unknown, auth = true) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(auth && token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}

/** Dọn dữ liệu thử bằng tài khoản quản trị DB (role pos_app cố ý không có quyền xoá mã kích hoạt). */
async function cleanup() {
  const db = superuserClient();
  await db.connect();
  try {
    const zz = "(SELECT id FROM tenants WHERE code LIKE 'ZZT%')";
    const inv = `(SELECT id FROM invoices WHERE tenant_id IN ${zz})`;
    const zzDev = "(SELECT d.id FROM devices d JOIN device_models m ON m.id = d.model_id WHERE m.brand LIKE 'ZZT%')";
    await db.query(`DELETE FROM supply_moves WHERE tenant_id IN ${zz} OR model_id IN (SELECT id FROM device_models WHERE brand LIKE 'ZZT%')`);
    await db.query(`DELETE FROM device_events WHERE device_id IN ${zzDev}`);
    await db.query(`UPDATE devices SET loan_for_id = NULL WHERE id IN ${zzDev}`);
    await db.query(`DELETE FROM devices WHERE id IN ${zzDev}`);
    await db.query("DELETE FROM device_models WHERE brand LIKE 'ZZT%'");
    await db.query(`DELETE FROM billing_payments WHERE invoice_id IN ${inv}`);
    await db.query(`DELETE FROM invoice_items WHERE invoice_id IN ${inv}`);
    await db.query(`DELETE FROM invoices WHERE tenant_id IN ${zz}`);
    await db.query("DELETE FROM bank_transactions WHERE provider = 'sepay' AND account_number IN ('0000111122', '999999999')");
    await db.query(`DELETE FROM activation_codes WHERE tenant_id IN ${zz}`);
    await db.query(`DELETE FROM pos_installations WHERE tenant_id IN ${zz}`);
    await db.query(`DELETE FROM subscriptions WHERE tenant_id IN ${zz}`);
    await db.query("DELETE FROM tenants WHERE code LIKE 'ZZT%'");
    await db.query("DELETE FROM holiday_windows WHERE name LIKE '%thử%'");
    const zzUsers = "(SELECT id FROM admin_users WHERE email LIKE 'zzt-%')";
    await db.query(`DELETE FROM audit_logs WHERE actor_id IN ${zzUsers}`);
    await db.query(`DELETE FROM device_events WHERE actor_id IN ${zzUsers}`);
    await db.query("DELETE FROM admin_users WHERE email LIKE 'zzt-%'");
  } finally {
    await db.end();
  }
}

before(async () => {
  await cleanup();
  server = createApp().listen(0);
  realtime = attachRealtime(server);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await cleanup();
  await realtime.close();
  server.close();
  await pool.end();
});

describe('Health & đăng nhập', () => {
  test('health báo DB đang chạy', async () => {
    const r = await api('GET', '/health', undefined, false);
    assert.equal(r.status, 200);
    assert.equal(r.body.db, 'up');
  });

  test('CORS: app mobile (PWA) gọi được /pos, /sync; /admin thì không', async () => {
    const pre = await fetch(base + '/pos/login', {
      method: 'OPTIONS',
      headers: { origin: 'https://shop.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');
    assert.match(pre.headers.get('access-control-allow-headers') ?? '', /authorization/);
    const sync = await fetch(base + '/sync/pull', { headers: { origin: 'https://shop.example' } });
    assert.equal(sync.headers.get('access-control-allow-origin'), '*');
    const admin = await fetch(base + '/admin/tenants', { headers: { origin: 'https://shop.example' } });
    assert.equal(admin.headers.get('access-control-allow-origin'), null);
  });

  test('sai mật khẩu → 401', async () => {
    const r = await api('POST', '/admin/auth/login', { email: config.ADMIN_EMAIL, password: 'sai-mat-khau' }, false);
    assert.equal(r.status, 401);
  });

  test('chưa đăng nhập → 401', async () => {
    const r = await api('GET', '/admin/tenants', undefined, false);
    assert.equal(r.status, 401);
  });

  test('token giả → 401', async () => {
    const res = await fetch(base + '/admin/tenants', { headers: { authorization: 'Bearer abc.def.ghi' } });
    assert.equal(res.status, 401);
  });

  test('đăng nhập đúng → nhận token', async () => {
    const r = await api('POST', '/admin/auth/login', { email: config.ADMIN_EMAIL, password: config.ADMIN_PASSWORD }, false);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.token);
    token = r.body.token;
    const me = await api('GET', '/admin/auth/me');
    assert.equal(me.body.role, 'super_admin');
  });
});

describe('Cửa hàng (tenants)', () => {
  let id = '';

  test('tạo shop, mã tự viết hoa', async () => {
    const r = await api('POST', '/admin/tenants', { code: 'zzta1', name: 'Shop Thử A', phone: '0912345678', tags: ['shop PC'] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.code, 'ZZTA1');
    assert.equal(r.body.status, 'lead');
    assert.equal(r.body.posCount, 0);
    id = r.body.id;
  });

  test('trùng mã → 409', async () => {
    const r = await api('POST', '/admin/tenants', { code: 'ZZTA1', name: 'Trùng' });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'Mã shop đã được dùng cho cửa hàng khác');
  });

  test('mã có dấu / ký tự lạ → 400', async () => {
    const r = await api('POST', '/admin/tenants', { code: 'ZZ Ă!', name: 'Sai mã' });
    assert.equal(r.status, 400);
    assert.ok(r.body.issues?.length);
  });

  test('tìm theo tên và sửa trạng thái', async () => {
    const list = await api('GET', '/admin/tenants?search=Shop%20Th%E1%BB%AD');
    assert.ok(list.body.some((t: any) => t.id === id));
    const p = await api('PATCH', `/admin/tenants/${id}`, { status: 'trial', ownerName: 'Anh Tư' });
    assert.equal(p.body.status, 'trial');
    assert.equal(p.body.ownerName, 'Anh Tư');
    assert.deepEqual(p.body.tags, ['shop PC']); // không gửi tags thì giữ nguyên
  });

  test('chọn loại hình + quy mô → tự gợi ý gói; chọn lại được; lưu báo giá; lọc theo loại hình', async () => {
    const plans = (await api('GET', '/admin/plans')).body as any[];
    const planId = (code: string) => plans.find((p) => p.code === code).id;

    const cafe = await api('POST', '/admin/tenants', { code: 'ZZTCAFE', name: 'Cafe Thử', shopType: 'cafe' });
    assert.equal(cafe.status, 201, JSON.stringify(cafe.body));
    assert.equal(cafe.body.shopType, 'cafe');
    assert.equal(cafe.body.shopScale, 'small');
    assert.equal(cafe.body.preferredPlanCode, 'fnb_basic');
    assert.equal(cafe.body.hardwareQuote, null);

    const big = await api('POST', '/admin/tenants', { code: 'ZZTCAFE2', name: 'Cafe Lớn', shopType: 'cafe', shopScale: 'large' });
    assert.equal(big.body.preferredPlanCode, 'fnb_pro');

    // Admin chọn lại gói khác gợi ý + lưu báo giá thiết bị
    const quote = { cycle: 'yearly', items: [{ modelId: null, type: 'printer_k80', name: 'Máy in bill K80', qty: 2, unitPrice: 900000 }] };
    const nail = await api('POST', '/admin/tenants', {
      code: 'ZZTNAIL',
      name: 'Nail Thử',
      shopType: 'beauty',
      shopScale: 'medium',
      preferredPlanId: planId('fnb_basic'),
      hardwareQuote: quote,
    });
    assert.equal(nail.body.preferredPlanCode, 'fnb_basic');
    assert.deepEqual(nail.body.hardwareQuote, quote);

    const p = await api('PATCH', `/admin/tenants/${cafe.body.id}`, { shopType: 'restaurant', preferredPlanId: planId('fnb_pro') });
    assert.equal(p.body.shopType, 'restaurant');
    assert.equal(p.body.preferredPlanCode, 'fnb_pro');

    const list = (await api('GET', '/admin/tenants?shopType=beauty')).body as any[];
    assert.ok(list.some((t) => t.id === nail.body.id));
    assert.ok(list.every((t) => t.shopType === 'beauty'));
    assert.equal((await api('POST', '/admin/tenants', { code: 'ZZTBAD', name: 'Sai loại', shopType: 'casino' })).status, 400);
    const k = await api('POST', '/admin/tenants', { code: 'ZZTKARA', name: 'Karaoke Thử', shopType: 'karaoke', shopScale: 'small' });
    assert.equal(k.status, 201, JSON.stringify(k.body));
    assert.deepEqual([k.body.shopType, k.body.preferredPlanCode], ['karaoke', 'fnb_basic']);
    const badQty = { cycle: 'yearly', items: [{ modelId: null, type: 'scanner', name: 'Máy quét', qty: 0, unitPrice: 1 }] };
    assert.equal((await api('POST', '/admin/tenants', { code: 'ZZTBAD', name: 'Sai SL', hardwareQuote: badQty })).status, 400);
  });

  test('SĐT kiểm tra ở máy chủ: có chữ → 400; dấu cách / chấm bỏ đi; +84 → 0; bỏ trống được', async () => {
    const bad = await api('POST', '/admin/tenants', { code: 'ZZTPH1', name: 'SĐT sai', phone: '09a1234567' });
    assert.equal(bad.status, 400);
    assert.match(JSON.stringify(bad.body), /chỉ gồm chữ số/);
    assert.equal((await api('POST', '/admin/tenants', { code: 'ZZTPH1', name: 'SĐT ngắn', phone: '0912' })).status, 400);
    const ok = await api('POST', '/admin/tenants', { code: 'ZZTPH1', name: 'SĐT đẹp', phone: '0912 345.678' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.phone, '0912345678');
    const p = await api('PATCH', `/admin/tenants/${ok.body.id}`, { phone: '+84 912 345 679' });
    assert.equal(p.body.phone, '0912345679');
    assert.equal((await api('PATCH', `/admin/tenants/${ok.body.id}`, { phone: '' })).body.phone, null);
  });

  test('id sai định dạng → 400, không tồn tại → 404', async () => {
    assert.equal((await api('GET', '/admin/tenants/abc')).status, 400);
    assert.equal((await api('GET', '/admin/tenants/00000000-0000-0000-0000-000000000000')).status, 404);
  });

  test('phân trang: limit/offset + tổng X-Total-Count; lọc shop tạo từ ngày (createdFrom)', async () => {
    for (const c of ['ZZTPG1', 'ZZTPG2', 'ZZTPG3']) assert.equal((await api('POST', '/admin/tenants', { code: c, name: `Shop phân trang ${c}` })).status, 201);
    const p1 = await api('GET', '/admin/tenants?search=ZZTPG&limit=2');
    assert.equal(p1.headers.get('x-total-count'), '3');
    assert.equal(p1.body.length, 2);
    const p2 = await api('GET', '/admin/tenants?search=ZZTPG&limit=2&offset=2');
    assert.equal(p2.body.length, 1);
    assert.ok(!p1.body.some((t: any) => t.id === p2.body[0].id));
    const later = await api('GET', `/admin/tenants?search=ZZTPG&createdFrom=${new Date(Date.now() + 86_400_000).toISOString()}`);
    assert.equal(later.headers.get('x-total-count'), '0');
    // Các danh sách khác cũng trả tổng, giữ nguyên dạng JSON cũ
    for (const path of ['/admin/invoices', '/admin/notifications', '/admin/devices', '/admin/bank-transactions?matched=all']) {
      const r = await api('GET', `${path}${path.includes('?') ? '&' : '?'}limit=1`);
      assert.equal(r.status, 200, path);
      assert.ok(Array.isArray(r.body) && r.body.length <= 1, path);
      assert.match(r.headers.get('x-total-count') ?? '', /^\d+$/, path);
    }
    for (const path of ['/admin/leads', '/admin/incidents']) {
      const r = await api('GET', `${path}?limit=1&offset=0`);
      assert.ok(Array.isArray(r.body.rows) && r.body.counts, path);
      assert.match(r.headers.get('x-total-count') ?? '', /^\d+$/, path);
    }
  });
});

describe('Gói cước', () => {
  test('có đủ 4 gói theo bảng giá', async () => {
    const r = await api('GET', '/admin/plans');
    const codes = r.body.map((p: any) => p.code);
    for (const c of ['retail_basic', 'retail_pro', 'fnb_basic', 'fnb_pro']) assert.ok(codes.includes(c), c);
    const basic = r.body.find((p: any) => p.code === 'retail_basic');
    assert.strictEqual(basic.priceMonthly, 99000); // number, không phải chuỗi
    assert.strictEqual(basic.priceYearly, 990000);
    assert.strictEqual(basic.priceSemiannual, 564000);
    assert.equal(basic.features.serialTracking, false);
    // Tính tiền theo giờ chỉ có ở gói F&B / Spa
    assert.deepEqual(
      ['retail_basic', 'retail_pro', 'fnb_basic', 'fnb_pro'].map((c) => r.body.find((p: any) => p.code === c).features.timeBilling === true),
      [false, false, true, true],
    );
    // Đặt chỗ / lịch hẹn cũng chỉ ở gói F&B / Spa
    assert.deepEqual(
      ['retail_basic', 'retail_pro', 'fnb_basic', 'fnb_pro'].map((c) => r.body.find((p: any) => p.code === c).features.reservations === true),
      [false, false, true, true],
    );
  });

  test('gói sai cấu trúc tính năng → 400', async () => {
    const r = await api('POST', '/admin/plans', { code: 'x_bad', name: 'Sai', vertical: 'retail', priceMonthly: 1, priceSemiannual: 1, priceYearly: 1, limits: {}, features: {} });
    assert.equal(r.status, 400);
  });
});

describe('Kích hoạt máy POS & license', () => {
  let tenantId = '';
  let token = '';
  const device = randomUUID();

  const newCode = async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/activation-codes`);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.code as string;
  };
  const activate = (code: string, deviceId = device) => api('POST', '/pos/activate', { code, deviceId, machineName: 'Quầy 1', appVersion: '0.1.0' }, false);
  const refresh = (t: string, deviceId = device) =>
    fetch(base + '/pos/license/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` },
      body: JSON.stringify({ deviceId }),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  before(async () => {
    const r = await api('POST', '/admin/tenants', { code: 'ZZTLIC', name: 'Shop License' });
    tenantId = r.body.id;
  });

  test('mã có dạng MÃSHOP-XXXXXX', async () => {
    assert.match(await newCode(), /^ZZTLIC-[A-HJ-NP-Z2-9]{6}$/);
  });

  test('mã sai → 400', async () => {
    assert.equal((await activate('ZZTLIC-AAAAAA')).status, 400);
  });

  test('kích hoạt lần đầu → tự tạo dùng thử 7 ngày gói Pro, ký Ed25519', async () => {
    const code = await newCode();
    const r = await activate(code.toLowerCase()); // gõ chữ thường vẫn được
    assert.equal(r.status, 200, JSON.stringify(r.body));
    token = r.body.token;
    const c = r.body.claims;
    assert.equal(c.tenant.code, 'ZZTLIC');
    assert.equal(c.tenant.status, 'trial');
    assert.equal(c.deviceId, device);
    assert.equal(c.terminalNo, 1);
    assert.equal(c.plan.code, 'retail_pro');
    assert.equal(c.plan.isTrial, true);
    assert.equal(c.features.serialTracking, true);
    const days = (Date.parse(c.periodEnd) - Date.now()) / 86_400_000;
    assert.ok(days > 6.9 && days <= 7, `periodEnd ${days} ngày`);
    assert.equal(token.split('.').length, 3);
    assert.equal(JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString()).alg, 'EdDSA');
  });

  test('mã đã dùng không dùng lại được', async () => {
    const codes = await api('GET', `/admin/tenants/${tenantId}/activation-codes`);
    assert.ok(codes.body.some((c: any) => c.usedAt && c.usedBy === 'Quầy 1'));
  });

  test('làm mới license đúng máy → token mới', async () => {
    const r = await refresh(token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.tenant.id, tenantId);
  });

  test('chép token sang máy khác → 401', async () => {
    assert.equal((await refresh(token, randomUUID())).status, 401);
  });

  test('sửa nội dung token (đổi gói) → chữ ký sai → 401', async () => {
    const [h, p, s] = token.split('.');
    const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
    payload.features.kds = true;
    const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`;
    assert.equal((await refresh(forged)).status, 401);
  });

  test('shop có loại hình → dùng thử theo gói gợi ý, license mang loại hình; đổi gói khi đang dùng thử → đổi luôn', async () => {
    const t = (await api('POST', '/admin/tenants', { code: 'ZZTLICF', name: 'Quán Cafe License', shopType: 'cafe' })).body;
    const code = (await api('POST', `/admin/tenants/${t.id}/activation-codes`)).body.code as string;
    const dev = randomUUID();
    const r = await activate(code, dev);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.tenant.shopType, 'cafe');
    assert.equal(r.body.claims.plan.code, 'fnb_basic');
    assert.equal(r.body.claims.plan.isTrial, true);
    assert.equal(r.body.claims.features.tableMap, true);

    const pro = ((await api('GET', '/admin/plans')).body as any[]).find((p) => p.code === 'fnb_pro');
    const p = await api('PATCH', `/admin/tenants/${t.id}`, { preferredPlanId: pro.id });
    assert.equal(p.body.planCode, 'fnb_pro');
    const again = await refresh(r.body.token, dev);
    assert.equal(again.body.claims.plan.code, 'fnb_pro');
    assert.equal(again.body.claims.plan.isTrial, true);
  });

  test('vượt giới hạn máy của gói → 409', async () => {
    // retail_pro cho 3 máy: đã có 1, thêm 2 máy nữa được, máy thứ 4 bị chặn.
    for (let i = 0; i < 2; i++) assert.equal((await activate(await newCode(), randomUUID())).status, 200);
    const r = await activate(await newCode(), randomUUID());
    assert.equal(r.status, 409);
    assert.match(r.body.error, /tối đa 3 máy/);
  });

  test('thu hồi máy → không làm mới được; kích hoạt lại đúng máy đó thì được', async () => {
    const list = await api('GET', `/admin/tenants/${tenantId}/installations`);
    const mine = list.body.find((i: any) => i.deviceId === device);
    assert.equal((await api('POST', `/admin/installations/${mine.id}/revoke`)).status, 200);
    assert.equal((await refresh(token)).status, 403);
    // Thu hồi giải phóng một suất (còn 2/3 máy) → kích hoạt lại chính máy đó bằng mã mới.
    const r = await activate(await newCode());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await refresh(r.body.token)).status, 200);
  });

  test('số máy POS: kích hoạt lại giữ số cũ, máy mới không dùng lại số của máy đã thu hồi', async () => {
    const list = (await api('GET', `/admin/tenants/${tenantId}/installations`)).body;
    assert.deepEqual(list.map((i: any) => i.terminalNo).sort(), [1, 2, 3]);
    assert.equal(list.find((i: any) => i.deviceId === device).terminalNo, 1);
    const third = list.find((i: any) => i.terminalNo === 3);
    await api('POST', `/admin/installations/${third.id}/revoke`);
    const r = await activate(await newCode(), randomUUID());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.terminalNo, 4);
  });

  test('huỷ mã chưa dùng → không kích hoạt được', async () => {
    const code = await newCode();
    const codes = await api('GET', `/admin/tenants/${tenantId}/activation-codes`);
    const id = codes.body.find((c: any) => code.endsWith(c.hint) && !c.usedAt).id;
    assert.equal((await api('POST', `/admin/activation-codes/${id}/revoke`)).status, 200);
    assert.equal((await activate(code, randomUUID())).status, 400);
  });
});

describe('Hoá đơn cước & gia hạn', () => {
  let tenantId = '';
  let license = '';
  const device = randomUUID();
  const plans: Record<string, string> = {};
  const DAY = 86_400_000;

  /** Chạy SQL bằng tài khoản quản trị DB — để giả lập thời gian (dời hạn gói). */
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.end();
    }
  };
  const sub = async () => (await su("SELECT p.code, s.billing_cycle, s.status, s.current_period_start AS start, s.current_period_end AS end FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.tenant_id = $1 AND s.status <> 'cancelled'", [tenantId]))[0];
  const pay = (id: string, amount: number) => api('POST', `/admin/invoices/${id}/payments`, { method: 'cash', amount });
  const pos = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${license}`, 'x-device-id': device },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const monthsBetween = (a: Date, b: Date) => (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();

  before(async () => {
    for (const p of (await api('GET', '/admin/plans')).body) plans[p.code] = p.id;
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTBILL', name: 'Shop Hoá Đơn' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    license = (await api('POST', '/pos/activate', { code, deviceId: device }, false)).body.token; // → dùng thử
  });

  let invoiceId = '';

  test('đăng ký gói năm khi đang dùng thử → hoá đơn INV, không trừ tiền dùng thử', async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_basic'], billingCycle: 'yearly' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.code, /^INV\d{9}$/);
    assert.equal(r.body.status, 'open');
    assert.equal(r.body.total, 990000);
    assert.equal(r.body.discount, 0);
    assert.match(r.body.items[0].description, /Đăng ký gói Bán lẻ Bình dân · 12 tháng/);
    invoiceId = r.body.id;
    assert.equal((await sub()).status, 'trial'); // chưa trả tiền → vẫn dùng thử
  });

  test('đã có hoá đơn gói đang mở → Admin không tạo thêm', async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_pro'], billingCycle: 'monthly' });
    assert.equal(r.status, 409);
  });

  test('desktop xem hoá đơn và bấm Gia hạn → dùng lại hoá đơn đang mở', async () => {
    const g = await pos('GET', '/pos/billing');
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.invoices.length, 1);
    const r = await pos('POST', '/pos/billing/renew', {});
    assert.equal(r.body.invoices.length, 1);
    assert.equal(r.body.invoices[0].id, invoiceId);
  });

  test('dùng thử, chưa có hoá đơn, không chọn gói → 400 yêu cầu chọn gói', async () => {
    const other = (await api('POST', '/admin/tenants', { code: 'ZZTBIL2', name: 'Shop 2' })).body.id;
    const code = (await api('POST', `/admin/tenants/${other}/activation-codes`)).body.code;
    const dev2 = randomUUID();
    const tok = (await api('POST', '/pos/activate', { code, deviceId: dev2 }, false)).body.token;
    const call = (body: unknown) =>
      fetch(base + '/pos/billing/renew', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}`, 'x-device-id': dev2 },
        body: JSON.stringify(body),
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
    assert.equal((await call({})).status, 400);
    const ok = await call({ planCode: 'retail_basic', billingCycle: 'semiannual' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.invoices[0].total, 564000);
  });

  test('desktop: thiếu x-device-id → 401', async () => {
    const r = await fetch(base + '/pos/billing', { headers: { authorization: `Bearer ${license}` } });
    assert.equal(r.status, 401);
  });

  test('thu thiếu → hoá đơn vẫn mở; thu đủ → áp gói năm, shop chuyển Đang dùng', async () => {
    const p1 = await pay(invoiceId, 500000);
    assert.equal(p1.body.status, 'open');
    assert.equal(p1.body.paidAmount, 500000);
    const p2 = await pay(invoiceId, 490000);
    assert.equal(p2.body.status, 'paid');
    assert.equal(p2.body.payments.length, 2);
    const s = await sub();
    assert.equal(s.code, 'retail_basic');
    assert.equal(s.status, 'active');
    assert.equal(monthsBetween(s.start, s.end), 12);
    assert.ok(Math.abs(s.start.getTime() - Date.now()) < 60_000, 'hết dùng thử → kỳ mới tính từ lúc trả');
    const t = await api('GET', `/admin/tenants/${tenantId}`);
    assert.equal(t.body.status, 'active');
  });

  test('license làm mới mang gói mới: hết dùng thử, tắt serial', async () => {
    const r = await fetch(base + '/pos/license/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${license}` },
      body: JSON.stringify({ deviceId: device }),
    }).then((x) => x.json() as Promise<any>);
    assert.equal(r.claims.plan.code, 'retail_basic');
    assert.equal(r.claims.plan.isTrial, false);
    assert.equal(r.claims.features.serialTracking, false);
    license = r.token;
  });

  test('thu tiền hoá đơn đã trả / huỷ hoá đơn đã thu → 409', async () => {
    assert.equal((await pay(invoiceId, 1000)).status, 409);
    assert.equal((await api('POST', `/admin/invoices/${invoiceId}/void`)).status, 409);
  });

  test('job gia hạn: tạo hoá đơn trước hạn 7 ngày, chạy lại không tạo trùng', async () => {
    const oldEnd = new Date(Date.now() + 3 * DAY);
    await su("UPDATE subscriptions SET current_period_end = $2 WHERE tenant_id = $1 AND status <> 'cancelled'", [tenantId, oldEnd]);
    const first = await withAdmin((db) => createDueRenewals(db));
    const second = await withAdmin((db) => createDueRenewals(db));
    const mine = (await api('GET', `/admin/invoices?tenantId=${tenantId}&status=open`)).body;
    assert.equal(mine.length, 1);
    assert.ok(first.includes(mine[0].id));
    assert.ok(!second.includes(mine[0].id));
    const detail = await api('GET', `/admin/invoices/${mine[0].id}`);
    assert.match(detail.body.items[0].description, /^Gia hạn/);
    // Trả đúng hạn → nối tiếp từ ngày hết hạn cũ (không mất 3 ngày còn lại)
    await pay(mine[0].id, detail.body.total);
    const s = await sub();
    assert.ok(Math.abs(s.start.getTime() - oldEnd.getTime()) < 1000, 'kỳ mới bắt đầu đúng ngày hết hạn cũ');
    assert.equal(monthsBetween(s.start, s.end), 12);
  });

  test('quá hạn lâu (đã khoá cứng) mới gia hạn → kỳ mới tính từ ngày trả', async () => {
    await su("UPDATE subscriptions SET current_period_start = now() - interval '400 days', current_period_end = now() - interval '20 days' WHERE tenant_id = $1 AND status <> 'cancelled'", [tenantId]);
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_basic'], billingCycle: 'yearly' });
    await pay(r.body.id, r.body.total);
    const s = await sub();
    assert.ok(Math.abs(s.start.getTime() - Date.now()) < 60_000);
  });

  test('đổi gói giữa kỳ → trừ tiền gói cũ chưa dùng', async () => {
    // Gói năm 990k, còn ~nửa kỳ → được trừ tối đa bằng giá gói mới
    await su("UPDATE subscriptions SET current_period_start = now() - interval '182 days', current_period_end = now() + interval '183 days' WHERE tenant_id = $1 AND status <> 'cancelled'", [tenantId]);
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_pro'], billingCycle: 'yearly' });
    assert.equal(r.body.subtotal, 1490000);
    assert.ok(r.body.discount > 480000 && r.body.discount < 510000, `trừ ${r.body.discount}`);
    assert.equal(r.body.discount % 1000, 0);
    assert.match(r.body.note, /tiền gói cũ chưa dùng/);
    await pay(r.body.id, r.body.total);
    const s = await sub();
    assert.equal(s.code, 'retail_pro');
    assert.ok(Math.abs(s.start.getTime() - Date.now()) < 60_000, 'đổi gói → kỳ mới từ bây giờ');
  });

  test('tiền cũ còn lại đủ trả gói mới → hoá đơn 0đ tự hoàn tất', async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_basic'], billingCycle: 'monthly' });
    assert.equal(r.body.total, 0);
    assert.equal(r.body.status, 'paid');
    assert.equal((await sub()).code, 'retail_basic');
  });

  test('huỷ hoá đơn chưa thu tiền', async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans['retail_pro'], billingCycle: 'monthly' });
    const v = await api('POST', `/admin/invoices/${r.body.id}/void`);
    assert.equal(v.body.status, 'void');
  });
});

describe('Webhook ngân hàng (SePay) tự gạch nợ', () => {
  let tenantId = '';
  let txn = 900000000 + Math.floor(Math.random() * 1000000);
  const KEY = process.env['SEPAY_API_KEY']!;

  const hook = (body: Record<string, unknown>, key: string | null = KEY) =>
    fetch(base + '/webhooks/sepay', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Apikey ${key}` } : {}) },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const tx = (content: string, amount: number, extra: Record<string, unknown> = {}) => ({
    id: ++txn,
    gateway: 'Vietcombank',
    transactionDate: '2026-10-03 14:02:37',
    accountNumber: '0000111122',
    content,
    transferType: 'in',
    transferAmount: amount,
    referenceCode: `FT${txn}`,
    ...extra,
  });
  const newInvoice = async (cycle = 'monthly') => {
    const plans = (await api('GET', '/admin/plans')).body;
    const planId = plans.find((p: any) => p.code === 'retail_basic').id;
    return (await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId, billingCycle: cycle })).body;
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTHOOK', name: 'Shop Webhook' })).body.id;
  });

  test('sai / thiếu API key → 401', async () => {
    assert.equal((await hook(tx('x', 1), null)).status, 401);
    assert.equal((await hook(tx('x', 1), 'sai-key')).status, 401);
  });

  test('hoá đơn có QR: đúng tài khoản nhận cước, số tiền, nội dung = mã hoá đơn', async () => {
    const inv = await newInvoice();
    assert.deepEqual(inv.payment, { bankBin: '970436', accountNo: '0000111122', accountName: 'POS TEST', amount: 99000, description: inv.code });
  });

  test('chuyển khoản đúng mã (ngân hàng chèn thêm chữ, viết thường) → tự gạch nợ, áp gói', async () => {
    const open = (await api('GET', `/admin/invoices?tenantId=${tenantId}&status=open`)).body[0];
    const body = tx(`MBVCB.123456 ${open.code.toLowerCase()} chuyen tien`, 99000);
    const r = await hook(body);
    assert.equal(r.status, 200);
    assert.equal(r.body.result, 'paid');
    const detail = (await api('GET', `/admin/invoices/${open.id}`)).body;
    assert.equal(detail.status, 'paid');
    assert.equal(detail.payments[0].method, 'vietqr');
    assert.equal(detail.payments[0].bankTxnId, String(body.id));
    // SePay gửi lại cùng giao dịch → không ghi nhận hai lần
    const again = await hook(body);
    assert.equal(again.body.result, 'duplicate');
    assert.equal((await api('GET', `/admin/invoices/${open.id}`)).body.payments.length, 1);
  });

  test('chuyển thiếu → hoá đơn vẫn mở, ghi nhận phần đã nhận', async () => {
    const inv = await newInvoice('semiannual');
    const r = await hook(tx(inv.code, 300000));
    assert.equal(r.body.result, 'partial');
    assert.equal((await api('GET', `/admin/invoices/${inv.id}`)).body.paidAmount, 300000);
    assert.equal((await hook(tx(`${inv.code} lan 2`, inv.total - 300000))).body.result, 'paid');
  });

  test('tiền ra / mã đơn POS / sai tài khoản / mã đã trả → không gạch nợ hoá đơn', async () => {
    assert.equal((await hook(tx('rut tien', 50000, { transferType: 'out' }))).body.result, 'ignored');
    assert.equal((await hook(tx('HD2610030001', 120000))).body.result, 'pos_order');
    // Shop đang gói 6 tháng → hoá đơn gia hạn cùng chu kỳ (không có giảm trừ đổi gói)
    const inv = await newInvoice('semiannual');
    assert.equal((await hook(tx(inv.code, inv.total, { accountNumber: '999999999' }))).body.result, 'unmatched');
    assert.equal((await api('GET', `/admin/invoices/${inv.id}`)).body.status, 'open');
    await hook(tx(inv.code, inv.total));
    assert.equal((await hook(tx(inv.code, inv.total))).body.result, 'unmatched'); // trả trùng → vào đối soát
  });

  test('ghi sai nội dung → đối soát tay gán vào hoá đơn', async () => {
    const inv = await newInvoice('semiannual');
    const body = tx('chuyen tien goi cuoc shop', inv.total);
    assert.equal((await hook(body)).body.result, 'unmatched');
    const list = (await api('GET', '/admin/bank-transactions')).body;
    const t = list.find((x: any) => x.txnId === String(body.id));
    assert.ok(t, 'giao dịch chưa khớp phải hiện trong danh sách đối soát');
    assert.equal((await api('POST', `/admin/bank-transactions/${t.id}/match`, { invoiceId: inv.id })).status, 200);
    assert.equal((await api('GET', `/admin/invoices/${inv.id}`)).body.status, 'paid');
    assert.equal((await api('POST', `/admin/bank-transactions/${t.id}/match`, { ignore: true })).status, 409);
  });
});

describe('Hết hạn: trạng thái tự động, kỳ nghỉ, mã mở khoá khẩn cấp', () => {
  const DAY = 86_400_000;
  let tenantId = '';
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.end();
    }
  };
  const setEnd = (msFromNow: number, subStatus = 'active') =>
    su(
      `UPDATE subscriptions SET status = $3, current_period_start = $2::timestamptz - interval '30 days', current_period_end = $2
       WHERE tenant_id = $1 AND status <> 'cancelled'`,
      [tenantId, new Date(Date.now() + msFromNow), subStatus],
    );
  const statusNow = async () => {
    await withAdmin((db) => updateTenantStatuses(db));
    return (await api('GET', `/admin/tenants/${tenantId}`)).body.status;
  };

  test('computeLockFrom: không nghỉ → giữ nguyên; Tết rơi vào khoảng khoá → lùi đúng số ngày nghỉ', () => {
    const end = new Date('2027-02-05T10:00:00+07:00');
    assert.equal(computeLockFrom(end, []).toISOString(), end.toISOString());
    assert.equal(computeLockFrom(end, [{ starts_on: '2027-01-01', ends_on: '2027-01-03' }]).toISOString(), end.toISOString(), 'nghỉ trước hạn không ảnh hưởng');
    const tet = computeLockFrom(end, [{ starts_on: '2027-02-06', ends_on: '2027-02-12' }]);
    assert.equal((tet.getTime() - end.getTime()) / DAY, 7, 'Tết 7 ngày → lùi 7 ngày');
    const partial = computeLockFrom(end, [{ starts_on: '2027-02-04', ends_on: '2027-02-07' }]);
    assert.equal(partial.toISOString(), new Date('2027-02-08T00:00:00+07:00').toISOString(), 'chỉ tính phần nghỉ sau hạn');
  });

  test('job đổi trạng thái theo mốc: dùng thử → ân hạn → khoá mềm → khoá cứng → lưu trữ', async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTEXP', name: 'Shop Hết Hạn' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    await api('POST', '/pos/activate', { code, deviceId: randomUUID() }, false); // tạo dùng thử 7 ngày
    assert.equal(await statusNow(), 'trial');
    await setEnd(10 * DAY);
    assert.equal(await statusNow(), 'active');
    await setEnd(-1 * DAY);
    assert.equal(await statusNow(), 'overdue_grace');
    await setEnd(-5 * DAY);
    assert.equal(await statusNow(), 'soft_locked');
    await setEnd(-9 * DAY);
    assert.equal(await statusNow(), 'suspended');
    await setEnd(-200 * DAY);
    assert.equal(await statusNow(), 'archived');
  });

  test('thêm kỳ nghỉ phủ lên mốc → shop đang khoá cứng quay về ân hạn; xoá kỳ nghỉ → khoá lại', async () => {
    await setEnd(-9 * DAY);
    assert.equal(await statusNow(), 'suspended');
    const d = (ms: number) => new Date(Date.now() + ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const h = await api('POST', '/admin/holidays', { name: 'Tết thử', startsOn: d(-9 * DAY), endsOn: d(-2 * DAY) });
    assert.equal(h.status, 201, JSON.stringify(h.body));
    assert.equal((await api('GET', `/admin/tenants/${tenantId}`)).body.status, 'overdue_grace', 'tạo kỳ nghỉ áp ngay');
    assert.equal((await api('DELETE', `/admin/holidays/${h.body.id}`)).status, 200);
    assert.equal((await api('GET', `/admin/tenants/${tenantId}`)).body.status, 'suspended');
  });

  test('kỳ nghỉ sai (kết thúc trước bắt đầu) → 400', async () => {
    assert.equal((await api('POST', '/admin/holidays', { name: 'Sai', startsOn: '2027-02-10', endsOn: '2027-02-01' })).status, 400);
  });

  test('lễ Việt Nam: âm lịch đúng (kể cả năm nhuận)', () => {
    assert.equal(lunarToSolar(1, 1, 2026), '2026-02-17');
    assert.equal(lunarToSolar(1, 1, 2027), '2027-02-06');
    assert.equal(lunarToSolar(10, 3, 2023), '2023-04-29'); // 2023 nhuận tháng 2
    const h = Object.fromEntries(vnHolidays(2026).map((x) => [x.key, [x.startsOn, x.endsOn]]));
    assert.deepEqual(h['vn:2026:tet'], ['2026-02-12', '2026-02-22']);
    assert.deepEqual(h['vn:2026:hung-kings'], ['2026-04-26', '2026-04-26']);
    assert.deepEqual(h['vn:2026:reunification'], ['2026-04-30', '2026-05-01']);
  });

  test('đồng bộ lễ Việt Nam: thêm năm nay + năm sau, không trùng; lễ tự động chỉ tắt được, không xoá', async () => {
    const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4));
    await api('POST', '/admin/holidays/sync-vn');
    const list = (await api('GET', '/admin/holidays')).body as { id: string; name: string; auto: boolean; disabled: boolean }[];
    const tet = list.find((x) => x.auto && x.name === `Tết Nguyên đán ${year + 1}`);
    assert.ok(tet, 'có Tết năm sau');
    assert.equal((await api('POST', '/admin/holidays/sync-vn')).body.added, 0, 'chạy lại không thêm trùng');
    assert.equal((await api('DELETE', `/admin/holidays/${tet.id}`)).status, 409);
    assert.equal((await api('PATCH', `/admin/holidays/${tet.id}`, { disabled: true })).status, 200);
    await api('POST', '/admin/holidays/sync-vn');
    const again = ((await api('GET', '/admin/holidays')).body as { id: string; disabled: boolean }[]).find((x) => x.id === tet.id);
    assert.equal(again?.disabled, true, 'đồng bộ không bật lại lễ admin đã tắt');
    // Dọn để lễ thật không làm lệch mốc khoá ở các test khác
    await withAdmin((db) => db.query('DELETE FROM holiday_windows WHERE auto_key IS NOT NULL'));
  });

  test('license mang lockFrom (đã lùi theo kỳ nghỉ)', async () => {
    const dev = randomUUID();
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const r = await api('POST', '/pos/activate', { code, deviceId: dev }, false);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.lockFrom, r.body.claims.periodEnd, 'không có kỳ nghỉ → trùng hạn');
  });

  test('mã mở khoá khẩn cấp: ký EdDSA, typ pos-unlock, đúng shop, hết hạn sau 72 giờ', async () => {
    const r = await api('POST', `/admin/tenants/${tenantId}/emergency-unlock`);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const [h, p, s] = r.body.token.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    assert.equal(header.alg, 'EdDSA');
    assert.equal(header.typ, 'pos-unlock');
    assert.equal(payload.tenantId, tenantId);
    const hours = (payload.exp * 1000 - Date.now()) / 3_600_000;
    assert.ok(hours > 71.9 && hours <= 72, `${hours} giờ`);
    const pub = createPublicKey(createPrivateKey(Buffer.from(process.env['LICENSE_PRIVATE_KEY'] ?? '', 'base64').toString()));
    assert.ok(cryptoVerify(null, Buffer.from(`${h}.${p}`), pub, Buffer.from(s, 'base64url')), 'chữ ký hợp lệ');
  });
});

describe('Row-Level Security — tách dữ liệu theo cửa hàng', () => {
  let a = '';
  let b = '';

  before(async () => {
    [a, b] = await withAdmin(async (db) => {
      const ids: string[] = [];
      for (const code of ['ZZTRA', 'ZZTRB']) {
        const t = await db.query<{ id: string }>('INSERT INTO tenants (code, name) VALUES ($1, $1) RETURNING id', [code]);
        ids.push(t.rows[0]!.id);
        await db.query('INSERT INTO pos_installations (tenant_id, device_id, machine_name, terminal_no) VALUES ($1, gen_random_uuid(), $2, 1)', [t.rows[0]!.id, `May ${code}`]);
      }
      return ids as [string, string];
    });
  });

  test('shop A chỉ thấy máy của shop A, kể cả khi KHÔNG có WHERE tenant_id', async () => {
    const rows = await withTenant(a, async (db) => (await db.query('SELECT tenant_id FROM pos_installations')).rows);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].tenant_id, a);
  });

  test('không đặt ngữ cảnh shop → không thấy dòng nào', async () => {
    const r = await pool.query('SELECT count(*)::int AS n FROM pos_installations');
    assert.equal(r.rows[0].n, 0);
  });

  test('shop A không ghi được dữ liệu vào shop B', async () => {
    await assert.rejects(
      withTenant(a, (db) => db.query('INSERT INTO pos_installations (tenant_id, device_id, terminal_no) VALUES ($1, gen_random_uuid(), 9)', [b])),
      /row-level security/,
    );
  });

  test('shop A không sửa/xoá được máy của shop B', async () => {
    const n = await withTenant(a, async (db) => (await db.query('DELETE FROM pos_installations WHERE tenant_id = $1', [b])).rowCount);
    assert.equal(n, 0);
  });

  test('Admin thấy máy của mọi shop', async () => {
    const n = await withAdmin(async (db) => (await db.query('SELECT count(*)::int AS n FROM pos_installations WHERE tenant_id = ANY($1)', [[a, b]])).rows[0].n);
    assert.equal(n, 2);
  });
});

describe('Webhook ngân hàng của shop → máy POS (bước F)', () => {
  const shops: { id: string; key: string; license: string; device: string }[] = [];
  let txn = 700000000 + Math.floor(Math.random() * 1000000);

  const shopHook = (key: string | null, content: string, amount: number, extra: Record<string, unknown> = {}) =>
    fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Apikey ${key}` } : {}) },
      body: JSON.stringify({
        id: ++txn,
        gateway: 'MBBank',
        transactionDate: '2026-10-03 15:30:00',
        accountNumber: '0123456789',
        content,
        transferType: 'in',
        transferAmount: amount,
        ...extra,
      }),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const events = (shop: (typeof shops)[number], after = 0, device = shop.device) =>
    fetch(`${base}/pos/bank-events?after=${after}`, { headers: { authorization: `Bearer ${shop.license}`, 'x-device-id': device } }).then(
      async (r) => ({ status: r.status, body: (await r.json()) as any }),
    );

  before(async () => {
    for (const code of ['ZZTSHA', 'ZZTSHB']) {
      const id = (await api('POST', '/admin/tenants', { code, name: `Shop ${code}` })).body.id;
      const act = (await api('POST', `/admin/tenants/${id}/activation-codes`)).body.code;
      const device = randomUUID();
      const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
      shops.push({ id, key: '', license, device });
    }
  });

  test('chưa cấu hình → máy POS biết là chưa có webhook', async () => {
    const r = await events(shops[0]!);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { configured: false, allowed: true, events: [] });
    assert.equal((await api('GET', `/admin/tenants/${shops[0]!.id}/bank-webhook`)).body.configured, false);
  });

  test('Admin cấp key: chỉ trả về một lần, DB giữ 4 ký tự cuối', async () => {
    for (const s of shops) {
      const r = await api('POST', `/admin/tenants/${s.id}/bank-webhook`);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.match(r.body.apiKey, /^shk_[\w-]{32}$/);
      assert.equal(r.body.path, '/webhooks/sepay/shop');
      s.key = r.body.apiKey;
    }
    const info = (await api('GET', `/admin/tenants/${shops[0]!.id}/bank-webhook`)).body;
    assert.equal(info.configured, true);
    assert.equal(info.keyHint, shops[0]!.key.slice(-4));
    assert.equal(info.apiKey, undefined);
  });

  test('sai / thiếu key → 401; key của shop không dùng được cho webhook cước', async () => {
    assert.equal((await shopHook(null, 'x', 1000)).status, 401);
    assert.equal((await shopHook('shk_sai', 'x', 1000)).status, 401);
    const r = await fetch(base + '/webhooks/sepay', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${shops[0]!.key}` },
      body: '{}',
    });
    assert.equal(r.status, 401);
  });

  test('tiền vào có mã đơn HD → máy POS của đúng shop nhận, shop khác không thấy', async () => {
    const a = shops[0]!;
    const b = shops[1]!;
    const r = await shopHook(a.key, 'NGUYEN VAN AN ck hd2610030007 mua hang', 350000);
    assert.equal(r.status, 200);
    assert.equal(r.body.result, 'recorded');
    await shopHook(a.key, 'chuyen tien', 50000); // không kèm mã đơn → vẫn báo loa
    await shopHook(a.key, 'rut tien', 20000, { transferType: 'out' }); // tiền ra → bỏ qua

    const ea = (await events(a)).body;
    assert.equal(ea.configured, true);
    assert.deepEqual(
      ea.events.map((e: any) => [e.amount, e.orderCode]),
      [
        [350000, 'HD2610030007'],
        [50000, null],
      ],
    );
    assert.deepEqual((await events(b)).body.events, []);

    // Con trỏ: chỉ lấy phần mới
    const last = ea.events.at(-1).id;
    assert.deepEqual((await events(a, last)).body.events, []);
    await shopHook(a.key, 'HD2610030008', 120000);
    assert.deepEqual((await events(a, last)).body.events.map((e: any) => e.orderCode), ['HD2610030008']);
  });

  test('SePay gửi lại cùng giao dịch → không ghi hai lần', async () => {
    const a = shops[0]!;
    const body = { id: 'dup-1', transactionDate: '2026-10-03 15:31:00', content: 'HD2610030009', transferType: 'in', transferAmount: 99000 };
    for (let i = 0; i < 2; i++) {
      const r = await fetch(base + '/webhooks/sepay/shop', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Apikey ${a.key}` },
        body: JSON.stringify(body),
      }).then((r) => r.json() as Promise<any>);
      assert.equal(r.result, i === 0 ? 'recorded' : 'duplicate');
    }
    const n = (await events(a)).body.events.filter((e: any) => e.orderCode === 'HD2610030009').length;
    assert.equal(n, 1);
  });

  test('RLS: ngữ cảnh shop B không đọc được giao dịch của shop A', async () => {
    const n = await withTenant(shops[1]!.id, async (db) => (await db.query('SELECT count(*)::int AS n FROM pos_bank_events')).rows[0].n);
    assert.equal(n, 0);
  });

  test('license máy khác / thiếu x-device-id → 401', async () => {
    assert.equal((await events(shops[0]!, 0, randomUUID())).status, 401);
  });

  test('cấp lại key → key cũ hết tác dụng; tắt webhook → máy POS biết', async () => {
    const a = shops[0]!;
    const old = a.key;
    a.key = (await api('POST', `/admin/tenants/${a.id}/bank-webhook`)).body.apiKey;
    assert.equal((await shopHook(old, 'HD2610030010', 1000)).status, 401);
    assert.equal((await shopHook(a.key, 'HD2610030010', 1000)).status, 200);
    assert.equal((await api('GET', `/admin/tenants/${a.id}/bank-events`)).body[0].orderCode, 'HD2610030010');
    assert.equal((await api('DELETE', `/admin/tenants/${a.id}/bank-webhook`)).status, 200);
    assert.equal((await shopHook(a.key, 'HD2610030011', 1000)).status, 401);
    assert.equal((await events(a)).body.configured, false);
  });
});

describe('Kho thiết bị & bảo hành (bước G)', () => {
  let tenantId = '';
  let otherTenantId = '';
  let modelId = '';
  let ids: string[] = [];
  const sn = () => `ZZ${Math.random().toString(36).slice(2, 10).toUpperCase()}`;

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTDEV', name: 'Shop Thiết Bị' })).body.id;
    otherTenantId = (await api('POST', '/admin/tenants', { code: 'ZZTDEV2', name: 'Shop Khác' })).body.id;
  });

  test('tạo mẫu máy; trùng hãng + mẫu → 409', async () => {
    const m = { type: 'printer_k80', brand: 'ZZT Xprinter', model: 'XP-K200L', costPrice: 900000, salePrice: 1350000, warrantyMonths: 12 };
    const r = await api('POST', '/admin/device-models', m);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    modelId = r.body.id;
    assert.equal(r.body.inStock, 0);
    assert.equal((await api('POST', '/admin/device-models', m)).status, 409);
  });

  test('nhập kho hàng loạt: serial viết hoa, trùng serial → 409 không nhập gì', async () => {
    const serials = [sn(), sn(), sn()];
    const r = await api('POST', '/admin/devices/bulk', { modelId, serials: serials.map((s) => s.toLowerCase()) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.created, 3);
    ids = r.body.ids;
    const dup = await api('POST', '/admin/devices/bulk', { modelId, serials: [sn(), serials[0]] });
    assert.equal(dup.status, 409);
    const models = (await api('GET', '/admin/device-models')).body;
    assert.equal(models.find((m: any) => m.id === modelId).inStock, 3);
    const d = (await api('GET', `/admin/devices/${ids[0]}`)).body;
    assert.equal(d.serial, serials[0]);
    assert.equal(d.events[0].type, 'stocked');
  });

  test('bán 2 máy → hoá đơn device_sale, bảo hành 12 tháng, máy đã bán không bán lại được', async () => {
    const r = await api('POST', '/admin/devices/sell', { tenantId, items: [{ deviceId: ids[0] }, { deviceId: ids[1], price: 1200000 }] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.invoice.total, 1350000 + 1200000);
    const inv = (await api('GET', `/admin/invoices/${r.body.invoice.id}`)).body;
    assert.deepEqual(
      inv.items.map((i: any) => i.type),
      ['device_sale', 'device_sale'],
    );
    const d = (await api('GET', `/admin/devices/${ids[0]}`)).body;
    assert.equal(d.status, 'installed');
    assert.equal(d.ownership, 'sold');
    assert.equal(d.tenantId, tenantId);
    const months = (Date.parse(d.warrantyUntil) - Date.now()) / (30.4 * 86400000);
    assert.ok(months > 11.5 && months < 12.5, String(months));
    assert.equal((await api('POST', '/admin/devices/sell', { tenantId: otherTenantId, items: [{ deviceId: ids[0] }] })).status, 409);
    const list = (await api('GET', `/admin/devices?tenantId=${tenantId}`)).body;
    assert.equal(list.length, 2);
  });

  test('thu tiền hoá đơn bán máy không đụng tới gói cước', async () => {
    const d = (await api('GET', `/admin/devices/${ids[0]}`)).body;
    const r = await api('POST', `/admin/invoices/${d.invoiceId}/payments`, { amount: 2550000, method: 'cash' });
    assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
    const t = (await api('GET', `/admin/tenants/${tenantId}`)).body;
    assert.equal(t.subscriptionId, null);
  });

  test('bảo hành: nhận máy + cho mượn máy kho → trả máy thu phí sửa, máy mượn về kho', async () => {
    const r = await api('POST', `/admin/devices/${ids[0]}/warranty-in`, { note: 'Kẹt giấy, không cắt', loanDeviceId: ids[2] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, 'repairing');
    assert.equal(r.body.loanDeviceId, ids[2]);
    const loan = (await api('GET', `/admin/devices/${ids[2]}`)).body;
    assert.deepEqual([loan.status, loan.ownership, loan.tenantId, loan.loanForId], ['installed', 'loan', tenantId, ids[0]]);
    // Máy đang cho mượn không bán được; đang sửa thì không nhận bảo hành lần nữa
    assert.equal((await api('POST', '/admin/devices/sell', { tenantId, items: [{ deviceId: ids[2] }] })).status, 409);
    assert.equal((await api('POST', `/admin/devices/${ids[0]}/warranty-in`, {})).status, 409);

    const out = await api('POST', `/admin/devices/${ids[0]}/warranty-out`, { note: 'Thay dao cắt — lỗi người dùng', repairFee: 250000 });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(out.body.status, 'installed');
    assert.equal(out.body.invoice.total, 250000);
    const back = (await api('GET', `/admin/devices/${ids[2]}`)).body;
    assert.deepEqual([back.status, back.ownership, back.tenantId], ['in_stock', 'stock', null]);
    const ev = (await api('GET', `/admin/devices/${ids[0]}`)).body.events.map((e: any) => e.type);
    assert.deepEqual(ev.slice(0, 3), ['warranty_out', 'warranty_in', 'sold']);
  });

  test('máy sửa quá 7 ngày và sắp hết bảo hành → cảnh báo', async () => {
    await api('POST', `/admin/devices/${ids[1]}/warranty-in`, {});
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("UPDATE devices SET repair_since = now() - interval '9 days' WHERE id = $1", [ids[1]]);
      await db.query("UPDATE devices SET warranty_until = now() + interval '10 days' WHERE id = $1", [ids[0]]);
    } finally {
      await db.end();
    }
    const a = (await api('GET', '/admin/devices/alerts')).body;
    assert.ok(a.longRepairs.some((d: any) => d.id === ids[1]));
    assert.ok(a.warrantyEnding.some((d: any) => d.id === ids[0]));
  });

  test('trả nhà phân phối chỉ với máy trong kho', async () => {
    assert.equal((await api('POST', `/admin/devices/${ids[0]}/dispose`, { to: 'returned' })).status, 409);
    const r = await api('POST', `/admin/devices/${ids[2]}/dispose`, { to: 'returned', note: 'Lỗi in mờ từ đầu' });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'returned');
  });

  test('RLS: shop chỉ thấy máy của mình, không thấy máy trong kho', async () => {
    const mine = await withTenant(tenantId, async (db) => (await db.query<{ id: string }>('SELECT id FROM devices')).rows.map((r) => r.id).sort());
    assert.deepEqual(mine, [ids[0]!, ids[1]!].sort());
    const other = await withTenant(otherTenantId, async (db) => (await db.query('SELECT count(*)::int AS n FROM devices')).rows[0].n);
    assert.equal(other, 0);
  });
});

describe('Nhận diện mã trong nội dung chuyển khoản', () => {
  test('mã đơn mới có số máy (12 số) và mã cũ (10 số)', () => {
    assert.deepEqual(classifyDescription('ck HD261003020015 mua ram'), { type: 'pos_order', code: 'HD261003020015' });
    assert.deepEqual(classifyDescription('hd2610030007'), { type: 'pos_order', code: 'HD2610030007' });
  });

  test('số phía sau dính liền khi bỏ dấu cách không làm đọc nhầm mã cũ', () => {
    // Bỏ dấu cách → "HD261003000712345": đọc 12 số sẽ ra HD261003000712 (sai)
    assert.deepEqual(classifyDescription('HD2610030007 12345'), { type: 'pos_order', code: 'HD2610030007' });
  });

  test('ngân hàng nối mã vào chuỗi khác', () => {
    assert.deepEqual(classifyDescription('MBVCB.987.HD261003010003.CT tu A'), { type: 'pos_order', code: 'HD261003010003' });
    assert.deepEqual(classifyDescription('IBFTHD261003010003'), { type: 'pos_order', code: 'HD261003010003' });
    assert.deepEqual(classifyDescription('INV261000012 gia han'), { type: 'invoice', code: 'INV261000012' });
  });
});

describe('Realtime WebSocket /pos/stream', () => {
  const shops: { id: string; license: string; device: string; key: string }[] = [];

  /** Mở kết nối, xác thực; trả về hàm chờ sự kiện kế tiếp. */
  function connect(license: string, deviceId: string) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/pos/stream');
    const queue: any[] = [];
    const waiters: ((m: any) => void)[] = [];
    let closeCode: number | null = null;
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      const w = waiters.shift();
      if (w) w(m);
      else queue.push(m);
    });
    ws.on('close', (code) => {
      closeCode = code;
      waiters.splice(0).forEach((w) => w({ type: 'closed', code }));
    });
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token: license, deviceId })));
    const next = (ms = 3000) =>
      new Promise<any>((resolve) => {
        if (queue.length) return resolve(queue.shift());
        if (closeCode !== null) return resolve({ type: 'closed', code: closeCode });
        const t = setTimeout(() => resolve({ type: 'timeout' }), ms);
        waiters.push((m) => {
          clearTimeout(t);
          resolve(m);
        });
      });
    return { ws, next };
  }

  before(async () => {
    for (const code of ['ZZTWSA', 'ZZTWSB']) {
      const id = (await api('POST', '/admin/tenants', { code, name: `Shop ${code}` })).body.id;
      const act = (await api('POST', `/admin/tenants/${id}/activation-codes`)).body.code;
      const device = randomUUID();
      const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
      const key = (await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey;
      shops.push({ id, license, device, key });
    }
  });

  test('license sai / máy khác → đóng 4401', async () => {
    assert.deepEqual(await connect('sai', randomUUID()).next(), { type: 'closed', code: 4401 });
    assert.deepEqual(await connect(shops[0]!.license, randomUUID()).next(), { type: 'closed', code: 4401 });
  });

  test('tiền vào tài khoản shop A → chỉ máy shop A được đánh thức', async () => {
    const a = connect(shops[0]!.license, shops[0]!.device);
    const b = connect(shops[1]!.license, shops[1]!.device);
    assert.equal((await a.next()).type, 'ready');
    assert.equal((await b.next()).type, 'ready');
    assert.equal(realtime.connections(shops[0]!.id), 1);
    await fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${shops[0]!.key}` },
      body: JSON.stringify({ id: `ws-${Date.now()}`, transactionDate: '2026-10-03 17:00:00', content: 'HD261003010001', transferType: 'in', transferAmount: 10000 }),
    });
    assert.deepEqual(await a.next(), { type: 'bank' });
    assert.deepEqual(await b.next(500), { type: 'timeout' });
    a.ws.close();
    b.ws.close();
  });

  test('thu đủ hoá đơn gói → máy nhận license; thu hồi máy → nhận license', async () => {
    const s = shops[0]!;
    const c = connect(s.license, s.device);
    assert.equal((await c.next()).type, 'ready');
    const plans = (await api('GET', '/admin/plans')).body;
    const inv = (await api('POST', `/admin/tenants/${s.id}/subscription`, { planId: plans.find((p: any) => p.code === 'retail_basic').id, billingCycle: 'monthly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    assert.deepEqual(await c.next(), { type: 'license' });
    const inst = (await api('GET', `/admin/tenants/${s.id}/installations`)).body[0];
    await api('POST', `/admin/installations/${inst.id}/revoke`);
    assert.deepEqual(await c.next(), { type: 'license' });
    c.ws.close();
  });
});

describe('Đồng bộ cloud /sync (bước H)', () => {
  let tenantId = '';
  let otherTenantId = '';
  const dev: { license: string; device: string }[] = [];
  let other: { license: string; device: string };

  const activateOn = async (tid: string) => {
    const act = (await api('POST', `/admin/tenants/${tid}/activation-codes`)).body.code;
    const device = randomUUID();
    const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
    return { license, device };
  };
  const call = (d: { license: string; device: string }, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.license}`, 'x-device-id': d.device },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const row = (d: { device: string }, id: string, extra: Record<string, unknown> = {}, at = new Date().toISOString(), version = 1) => ({
    id,
    created_at: at,
    updated_at: at,
    deleted_at: null,
    version,
    device_id: d.device,
    dirty: 1,
    ...extra,
  });
  const setStatus = async (status: string) => {
    const db = superuserClient();
    await db.connect();
    try {
      await db.query('UPDATE tenants SET status = $2 WHERE id = $1', [tenantId, status]);
    } finally {
      await db.end();
    }
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTSYNC', name: 'Shop Đồng Bộ' })).body.id;
    otherTenantId = (await api('POST', '/admin/tenants', { code: 'ZZTSYNC2', name: 'Shop Khác' })).body.id;
    dev.push(await activateOn(tenantId), await activateOn(tenantId));
    other = await activateOn(otherTenantId);
  });

  test('máy A đẩy sản phẩm + đơn → máy B kéo về được, máy A không nhận lại bản của chính mình', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const r1 = await call(a, 'POST', '/sync/push', { entity: 'products', rows: [row(a, 'p1', { sku: 'RAM16', name: 'RAM 16GB', stock_qty: 5 })] });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.deepEqual(r1.body, { received: 1, accepted: 1 });
    await call(a, 'POST', '/sync/push', { entity: 'orders', rows: [row(a, 'o1', { code: 'HD261003010001', total: 350000, status: 'paid' })] });

    const pb = await call(b, 'GET', '/sync/pull?after=0');
    assert.equal(pb.status, 200, JSON.stringify(pb.body));
    assert.deepEqual(
      pb.body.rows.map((r: any) => [r.entity, r.data.id]),
      [
        ['products', 'p1'],
        ['orders', 'o1'],
      ],
    );
    assert.equal(pb.body.rows[0].data.dirty, undefined, 'cột dirty chỉ có ở máy');
    assert.equal(pb.body.hasMore, false);
    const pa = await call(a, 'GET', '/sync/pull?after=0');
    assert.deepEqual(pa.body.rows, []);
    assert.ok(pa.body.cursor >= pb.body.cursor, 'con trỏ máy A vẫn tiến qua bản của chính nó');
    // Kéo lại từ con trỏ → không có gì mới
    assert.deepEqual((await call(b, 'GET', `/sync/pull?after=${pb.body.cursor}`)).body.rows, []);
  });

  test('bản cũ hơn (máy offline lâu mới đẩy) không ghi đè bản mới hơn', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const later = new Date(Date.now() + 60_000).toISOString();
    await call(b, 'POST', '/sync/push', { entity: 'products', rows: [row(b, 'p1', { sku: 'RAM16', name: 'RAM 16GB DDR5' }, later, 2)] });
    const stale = await call(a, 'POST', '/sync/push', { entity: 'products', rows: [row(a, 'p1', { sku: 'RAM16', name: 'RAM cũ' }, new Date().toISOString(), 2)] });
    assert.deepEqual(stale.body, { received: 1, accepted: 0 });
    const pa = await call(a, 'GET', '/sync/pull?after=0');
    assert.equal(pa.body.rows.find((r: any) => r.data.id === 'p1').data.name, 'RAM 16GB DDR5');
  });

  test('lô / hạn dùng (product_batches) đồng bộ được giữa các máy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const r = await call(a, 'POST', '/sync/push', { entity: 'product_batches', rows: [row(a, 'lot1', { product_id: 'p1', batch_no: 'L01', expiry_date: '2027-01-01' })] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pulled = (await call(b, 'GET', '/sync/pull?after=0&limit=500')).body.rows.filter((x: any) => x.entity === 'product_batches');
    assert.deepEqual(pulled.map((x: any) => x.data.batch_no), ['L01']);
  });

  test('bàn / phòng (dining_tables) và đơn tại bàn đồng bộ được giữa các máy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const t = await call(a, 'POST', '/sync/push', { entity: 'dining_tables', rows: [row(a, 'tb1', { name: 'Bàn 1', area: 'Tầng 1', sort_order: 1 })] });
    assert.equal(t.status, 200, JSON.stringify(t.body));
    await call(a, 'POST', '/sync/push', { entity: 'orders', rows: [row(a, 'o-tb1', { code: 'HD261003010099', status: 'draft', table_id: 'tb1', total: 0 })] });
    const pulled = (await call(b, 'GET', '/sync/pull?after=0&limit=500')).body.rows;
    assert.deepEqual(pulled.filter((x: any) => x.entity === 'dining_tables').map((x: any) => x.data.name), ['Bàn 1']);
    assert.equal(pulled.find((x: any) => x.entity === 'orders' && x.data.id === 'o-tb1')?.data.table_id, 'tb1');
  });

  test('bảng giá giờ + phiên tính giờ (karaoke, bida) đồng bộ được giữa các máy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const rate = await call(a, 'POST', '/sync/push', { entity: 'time_rates', rows: [row(a, 'rate1', { name: 'Phòng thường', product_id: 'p-gio', price_per_hour: 120000, windows: '[]' })] });
    assert.equal(rate.status, 200, JSON.stringify(rate.body));
    const ses = await call(a, 'POST', '/sync/push', { entity: 'time_sessions', rows: [row(a, 'ses1', { order_id: 'o-tb1', table_id: 'tb1', rate_id: 'rate1', started_at: new Date().toISOString(), ended_at: null, pauses: '[]' })] });
    assert.equal(ses.status, 200, JSON.stringify(ses.body));
    const pulled = (await call(b, 'GET', '/sync/pull?after=0&limit=500')).body.rows;
    assert.equal(pulled.find((x: any) => x.entity === 'time_sessions')?.data.rate_id, 'rate1');
    assert.equal(pulled.find((x: any) => x.entity === 'time_rates')?.data.price_per_hour, 120000);
  });

  test('nhóm tuỳ chọn món + tuỳ chọn trên dòng đơn đồng bộ được giữa các máy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const options = JSON.stringify([{ id: 'l', name: 'Size L', price: 6000, isDefault: false }]);
    const g = await call(a, 'POST', '/sync/push', { entity: 'option_groups', rows: [row(a, 'og1', { name: 'Size', required: 1, multiple: 0, options, category_ids: '[]', product_ids: '[]' })] });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    const item = await call(a, 'POST', '/sync/push', {
      entity: 'order_items',
      rows: [row(a, 'oi-opt1', { order_id: 'o-tb1', product_id: 'p1', product_name: 'Trà sữa', qty: 1, unit_price: 36000, line_total: 36000, options: '[{"group":"Size","name":"Size L","price":6000}]' })],
    });
    assert.equal(item.status, 200, JSON.stringify(item.body));
    const pulled = (await call(b, 'GET', '/sync/pull?after=0&limit=500')).body.rows;
    assert.equal(pulled.find((x: any) => x.entity === 'option_groups')?.data.options, options);
    assert.match(pulled.find((x: any) => x.entity === 'order_items' && x.data.id === 'oi-opt1')?.data.options, /Size L/);
  });

  test('lịch đặt chỗ (reservations) đồng bộ được giữa các máy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const r = await call(a, 'POST', '/sync/push', {
      entity: 'reservations',
      rows: [row(a, 'resv1', { customer_name: 'Anh Nam', table_id: 'tb1', start_at: new Date().toISOString(), duration_minutes: 120, status: 'booked', deposit: 200000 })],
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pulled = (await call(b, 'GET', '/sync/pull?after=0&limit=500')).body.rows;
    assert.equal(pulled.find((x: any) => x.entity === 'reservations')?.data.customer_name, 'Anh Nam');
  });

  test('ảnh sản phẩm: tải lên theo mã băm, máy khác cùng shop tải về, shop khác không thấy', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(8, 7)]);
    const name = `${createHash('sha256').update(webp).digest('hex')}.webp`;
    const put = (d: typeof other, n: string, body: Buffer, type = 'image/webp') =>
      fetch(`${base}/sync/images/${n}`, { method: 'PUT', headers: { 'content-type': type, authorization: `Bearer ${d.license}`, 'x-device-id': d.device }, body });
    const get = (d: typeof other, n: string) => fetch(`${base}/sync/images/${n}`, { headers: { authorization: `Bearer ${d.license}`, 'x-device-id': d.device } });
    assert.equal((await get(a, name)).status, 404);
    assert.equal((await put(a, name, webp)).status, 201);
    assert.equal((await put(a, name, webp)).status, 201, 'tải lại cùng ảnh không lỗi');
    const g = await get(b, name);
    assert.equal(g.status, 200);
    assert.deepEqual(Buffer.from(await g.arrayBuffer()), webp);
    assert.equal((await get(other, name)).status, 404, 'shop khác không thấy');
    assert.equal((await put(a, `${'0'.repeat(64)}.webp`, webp)).status, 400, 'mã băm sai');
    assert.equal((await put(a, name, Buffer.from('not webp at all'))).status, 400);
    assert.equal((await put(a, '../x.webp', webp)).status, 404);
  });

  test('phân trang: limit nhỏ → hasMore, con trỏ theo seq', async () => {
    const [a, b] = dev as [typeof other, typeof other];
    const rows = Array.from({ length: 5 }, (_, i) => row(a, `c${i}`, { name: `Khách ${i}` }));
    await call(a, 'POST', '/sync/push', { entity: 'customers', rows });
    let after = 0;
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) {
      const p = (await call(b, 'GET', `/sync/pull?after=${after}&limit=2`)).body;
      seen.push(...p.rows.filter((r: any) => r.entity === 'customers').map((r: any) => r.data.id));
      after = p.cursor;
      if (!p.hasMore) break;
    }
    assert.deepEqual(seen.sort(), ['c0', 'c1', 'c2', 'c3', 'c4']);
  });

  test('dữ liệu không hợp lệ → 400; bảng lạ → 400; trùng id trong một lần đẩy → 400', async () => {
    const [a] = dev as [typeof other];
    assert.equal((await call(a, 'POST', '/sync/push', { entity: 'admin_users', rows: [row(a, 'x')] })).status, 400);
    assert.equal((await call(a, 'POST', '/sync/push', { entity: 'products', rows: [{ id: 'x' }] })).status, 400);
    assert.equal((await call(a, 'POST', '/sync/push', { entity: 'products', rows: [row(a, 'd'), row(a, 'd')] })).status, 400);
  });

  test('shop khác không thấy dữ liệu (RLS) và máy lạ không đẩy được', async () => {
    assert.deepEqual((await call(other, 'GET', '/sync/pull?after=0')).body.rows, []);
    const n = await withTenant(otherTenantId, async (db) => (await db.query('SELECT count(*)::int AS n FROM sync_records')).rows[0].n);
    assert.equal(n, 0);
    assert.equal((await call({ license: dev[0]!.license, device: randomUUID() }, 'GET', '/sync/pull')).status, 401);
  });

  test('khoá cứng → đẩy 402 (vẫn kéo được); lưu trữ → kéo cũng 402; mở lại → đẩy được', async () => {
    const [a] = dev as [typeof other];
    await setStatus('suspended');
    const p = await call(a, 'POST', '/sync/push', { entity: 'orders', rows: [row(a, 'o2', { code: 'HD261003010002' })] });
    assert.equal(p.status, 402);
    assert.match(p.body.error, /đồng bộ bù/);
    assert.equal((await call(a, 'GET', '/sync/pull')).status, 200);
    await setStatus('archived');
    assert.equal((await call(a, 'GET', '/sync/pull')).status, 402);
    await setStatus('trial');
    assert.equal((await call(a, 'POST', '/sync/push', { entity: 'orders', rows: [row(a, 'o2', { code: 'HD261003010002' })] })).status, 200);
  });
});

describe('Lưu trữ lạnh dữ liệu cloud (H+180)', () => {
  let tenantId = '';
  let d: { license: string; device: string };
  const call = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.license}`, 'x-device-id': d.device },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTCOLD', name: 'Shop Lưu Trữ' })).body.id;
    const act = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const device = randomUUID();
    d = { device, license: (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token };
    const at = new Date().toISOString();
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: `o${i}`,
      created_at: at,
      updated_at: at,
      deleted_at: null,
      version: 1,
      device_id: device,
      code: `HD2610030100${String(i).padStart(2, '0')}`,
      total: 100000 + i,
      status: 'paid',
    }));
    assert.equal((await call('POST', '/sync/push', { entity: 'orders', rows })).status, 200);
  });

  test('shop sang archived → job nén dữ liệu cloud, bảng nóng trống, máy POS nhận 402', async () => {
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("UPDATE tenants SET status = 'archived' WHERE id = $1", [tenantId]);
    } finally {
      await db.end();
    }
    const r = await withAdmin((db) => runArchiveJob(db));
    assert.ok(r.archived >= 1);
    const s = (await api('GET', `/admin/tenants/${tenantId}/cloud-data`)).body;
    assert.equal(s.total, 0);
    assert.equal(s.archives.length, 1);
    assert.equal(s.archives[0].rowCount, 120);
    assert.ok(s.archives[0].gzBytes < s.archives[0].rawBytes / 3, `nén ${s.archives[0].gzBytes}/${s.archives[0].rawBytes}`);
    assert.equal(s.archives[0].restoredAt, null);
    assert.equal((await call('GET', '/sync/pull')).status, 402);
  });

  test('bản lưu giữ tới hết hạn gói + 12 tháng, báo trước 30 và 7 ngày (mỗi mốc một lần)', async () => {
    const db = superuserClient();
    await db.connect();
    try {
      const a = (
        await db.query(
          `SELECT a.id, a.expires_at, s.current_period_end FROM tenant_archives a JOIN subscriptions s ON s.tenant_id = a.tenant_id
           WHERE a.tenant_id = $1 AND a.restored_at IS NULL`,
          [tenantId],
        )
      ).rows[0];
      const want = Math.max(a.current_period_end.getTime() + 365 * 86_400_000, Date.now() + 30 * 86_400_000);
      assert.ok(Math.abs(a.expires_at.getTime() - want) < 60_000, `hạn xoá ${a.expires_at.toISOString()}`);

      const purgeNotes = async () =>
        (await db.query("SELECT dedupe_key, preview FROM notifications WHERE tenant_id = $1 AND template = 'data_purge' ORDER BY created_at", [tenantId])).rows;
      await db.query("UPDATE tenant_archives SET expires_at = now() + interval '20 days' WHERE id = $1", [a.id]);
      await withAdmin((x) => warnUpcomingPurges(x));
      await withAdmin((x) => warnUpcomingPurges(x)); // chạy lại không gửi trùng
      let notes = await purgeNotes();
      assert.deepEqual(notes.map((n) => n.dedupe_key), [`purge:${a.id}:30`]);
      assert.match(notes[0].preview, /còn 20 ngày/);

      await db.query("UPDATE tenant_archives SET expires_at = now() + interval '5 days' WHERE id = $1", [a.id]);
      await withAdmin((x) => warnUpcomingPurges(x));
      notes = await purgeNotes();
      assert.deepEqual(notes.map((n) => n.dedupe_key), [`purge:${a.id}:30`, `purge:${a.id}:7`]);

      await db.query('UPDATE tenant_archives SET expires_at = $2 WHERE id = $1', [a.id, a.expires_at]); // trả lại cho test khôi phục
    } finally {
      await db.end();
    }
  });

  test('gia hạn (thu đủ hoá đơn gói) → tự khôi phục, máy POS kéo lại được', async () => {
    const plans = (await api('GET', '/admin/plans')).body;
    const inv = (await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans.find((p: any) => p.code === 'retail_pro').id, billingCycle: 'monthly' }))
      .body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    const s = (await api('GET', `/admin/tenants/${tenantId}/cloud-data`)).body;
    assert.equal(s.total, 120);
    assert.ok(s.archives[0].restoredAt);
    // Máy khác (hoặc máy cài lại) kéo được toàn bộ; máy ghi gốc thì bỏ qua bản của chính mình
    const act = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const device = randomUUID();
    const actRes = await api('POST', '/pos/activate', { code: act, deviceId: device }, false);
    assert.equal(actRes.status, 200, JSON.stringify(actRes.body));
    const license = actRes.body.token;
    const p = await fetch(`${base}/sync/pull?after=0&limit=500`, { headers: { authorization: `Bearer ${license}`, 'x-device-id': device } }).then((r) => r.json() as any);
    assert.equal(p.rows?.length, 120, JSON.stringify(p).slice(0, 300));
  });

  test('lưu trữ tay khi không có dữ liệu → 409', async () => {
    const other = (await api('POST', '/admin/tenants', { code: 'ZZTCOLD2', name: 'Shop Trống' })).body.id;
    assert.equal((await api('POST', `/admin/tenants/${other}/cloud-archive`)).status, 409);
  });
});

describe('Cổng chủ shop /portal', () => {
  let tenantId = '';
  let otherTenantId = '';
  let owner = { id: '', email: '', password: '', token: '' };
  let otherToken = '';
  /** Đẩy dữ liệu đồng bộ bằng license máy POS của shop (gán trong before). */
  let pushAs: (entity: string, rows: unknown[]) => Promise<Response> = async () => new Response();
  let pushDevice = '';
  let pullAs: () => Promise<any> = async () => ({});
  let cashier = { email: '', password: '', id: '' };

  const portal = (t: string, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const login = (email: string, password: string) => portal('', 'POST', '/portal/auth/login', { email, password });

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTOWN', name: 'Shop Chủ' })).body.id;
    otherTenantId = (await api('POST', '/admin/tenants', { code: 'ZZTOWN2', name: 'Shop Hàng Xóm' })).body.id;
    // Dữ liệu bán hàng đồng bộ từ máy POS: 2 đơn hôm 1/10 (giờ VN), 1 đơn 2/10, 1 đơn huỷ
    const act = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const device = randomUUID();
    const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
    const push = (entity: string, rows: any[]) =>
      fetch(base + '/sync/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${license}`, 'x-device-id': device },
        body: JSON.stringify({ entity, rows }),
      });
    pushAs = push;
    pullAs = () =>
      fetch(base + '/sync/pull?after=0', { headers: { authorization: `Bearer ${license}`, 'x-device-id': device } }).then((x) => x.json());
    pushDevice = device;
    const meta = (id: string, at: string) => ({ id, created_at: at, updated_at: at, deleted_at: null, version: 1, device_id: device });
    // 2026-09-30T17:30Z = 00:30 ngày 1/10 giờ VN
    await push('orders', [
      { ...meta('o1', '2026-09-30T17:30:00.000Z'), code: 'HD261001010001', status: 'paid', total: 300000 },
      { ...meta('o2', '2026-10-01T09:00:00.000Z'), code: 'HD261001010002', status: 'paid', total: 200000 },
      { ...meta('o3', '2026-10-02T03:00:00.000Z'), code: 'HD261002010001', status: 'paid', total: 150000 },
      { ...meta('o4', '2026-10-02T04:00:00.000Z'), code: 'HD261002010002', status: 'cancelled', total: 999000 },
    ]);
    await push('order_items', [
      { ...meta('i1', '2026-09-30T17:30:00.000Z'), order_id: 'o1', product_name: 'RAM 16GB', qty: 2, line_total: 300000 },
      { ...meta('i2', '2026-10-01T09:00:00.000Z'), order_id: 'o2', product_name: 'Cáp HDMI', qty: 4, line_total: 200000 },
      { ...meta('i3', '2026-10-02T03:00:00.000Z'), order_id: 'o3', product_name: 'RAM 16GB', qty: 1, line_total: 150000 },
      { ...meta('i4', '2026-10-02T04:00:00.000Z'), order_id: 'o4', product_name: 'VGA', qty: 1, line_total: 999000 },
    ]);
    await push('payments', [
      { ...meta('p1', '2026-09-30T17:30:00.000Z'), order_id: 'o1', method: 'cash', amount: 300000, status: 'confirmed' },
      { ...meta('p2', '2026-10-01T09:00:00.000Z'), order_id: 'o2', method: 'vietqr', amount: 200000, status: 'confirmed' },
      { ...meta('p3', '2026-10-02T03:00:00.000Z'), order_id: 'o3', method: 'vietqr', amount: 150000, status: 'confirmed' },
    ]);
  });

  test('Admin tạo tài khoản chủ shop → mật khẩu tạm hiện một lần; trùng email → 409', async () => {
    const email = `zzt-owner-${Date.now()}@example.com`;
    const r = await api('POST', `/admin/tenants/${tenantId}/owners`, { email, name: 'Anh Minh' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.password, /^[A-Za-z0-9]{10}$/);
    owner = { id: r.body.id, email, password: r.body.password, token: '' };
    assert.equal((await api('POST', `/admin/tenants/${otherTenantId}/owners`, { email: email.toUpperCase(), name: 'X' })).status, 409);
    const list = (await api('GET', `/admin/tenants/${tenantId}/owners`)).body;
    assert.equal(list[0].mustChangePassword, true);
    assert.equal(list[0].password_hash, undefined);
    const o2 = await api('POST', `/admin/tenants/${otherTenantId}/owners`, { email: `zzt-neighbor-${Date.now()}@example.com`, name: 'Chị Lan' });
    otherToken = (await login(o2.body.email, o2.body.password)).body.token;
  });

  test('đăng nhập: sai mật khẩu 401; đúng → phải đổi mật khẩu lần đầu', async () => {
    assert.equal((await login(owner.email, 'sai-mat-khau')).status, 401);
    const r = await login(owner.email.toUpperCase(), owner.password);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.user.mustChangePassword, true);
    owner.token = r.body.token;
    assert.equal((await portal(owner.token, 'POST', '/portal/password', { current: 'sai', next: 'MatKhauMoi123' })).status, 400);
    assert.equal((await portal(owner.token, 'POST', '/portal/password', { current: owner.password, next: 'MatKhauMoi123' })).status, 200);
    assert.equal((await portal(owner.token, 'GET', '/portal/me')).body.mustChangePassword, false);
    assert.equal((await login(owner.email, 'MatKhauMoi123')).status, 200);
  });

  test('token chủ shop không dùng được cho Admin; token Admin không dùng được cho cổng', async () => {
    assert.equal((await portal(owner.token, 'GET', '/admin/tenants')).status, 401);
    assert.equal((await portal(token, 'GET', '/portal/me')).status, 401);
    assert.equal((await portal('', 'GET', '/portal/overview')).status, 401);
  });

  test('tổng quan: gói, máy POS, hoá đơn chờ kèm QR — chỉ của shop mình', async () => {
    const plans = (await api('GET', '/admin/plans')).body;
    await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans.find((p: any) => p.code === 'retail_basic').id, billingCycle: 'yearly' });
    const r = await portal(owner.token, 'GET', '/portal/overview');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tenant.name, 'Shop Chủ');
    assert.equal(r.body.posInstallations.length, 1);
    assert.equal(r.body.posInstallations[0].terminalNo, 1);
    assert.equal(r.body.openInvoices.length, 1);
    assert.equal(r.body.openInvoices[0].payment.description, r.body.openInvoices[0].code);
    assert.equal(r.body.sync.records, 11);
    const n = (await portal(otherToken, 'GET', '/portal/overview')).body;
    assert.deepEqual([n.openInvoices.length, n.posInstallations.length, n.sync.records], [0, 0, 0]);
    assert.equal((await portal(otherToken, 'GET', '/portal/invoices')).body.length, 0);
  });

  test('báo cáo bán hàng theo ngày giờ VN, bỏ đơn huỷ; top sản phẩm và phương thức thanh toán', async () => {
    const r = await portal(owner.token, 'GET', '/portal/reports/sales?from=2026-10-01&to=2026-10-02');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.revenue, 650000);
    assert.equal(r.body.orders, 3);
    assert.deepEqual(
      r.body.days.map((d: any) => [d.day, d.orders, d.revenue]),
      [
        ['2026-10-01', 2, 500000],
        ['2026-10-02', 1, 150000],
      ],
    );
    assert.deepEqual(r.body.topProducts[0], { name: 'RAM 16GB', qty: 3, revenue: 450000 });
    assert.deepEqual(
      r.body.methods.map((m: any) => [m.method, m.amount]),
      [
        ['vietqr', 350000],
        ['cash', 300000],
      ],
    );
    assert.equal((await portal(otherToken, 'GET', '/portal/reports/sales?from=2026-10-01&to=2026-10-02')).body.revenue, 0);
    assert.equal((await portal(owner.token, 'GET', '/portal/reports/sales?from=2026-10-05&to=2026-10-01')).status, 400);
    assert.equal((await portal(owner.token, 'GET', '/portal/reports/sales?from=2025-01-01&to=2026-10-01')).status, 400, 'tối đa 1 năm');
  });

  test('trả hàng (phiếu từ máy POS) trừ doanh thu ngày trả', async () => {
    const before = (await portal(owner.token, 'GET', '/portal/reports/sales?from=2026-10-01&to=2026-10-02')).body;
    const at = '2026-10-02T05:00:00.000Z';
    await pushAs('order_returns', [
      { id: 'ret1', created_at: at, updated_at: at, deleted_at: null, version: 1, device_id: pushDevice, order_id: 'o1', code: 'TH261002001', refund_amount: 150000, refund_method: 'cash', restock: 1 },
    ]);
    const after = (await portal(owner.token, 'GET', '/portal/reports/sales?from=2026-10-01&to=2026-10-02')).body;
    assert.equal(after.revenue, before.revenue - 150000);
    assert.equal(after.refunds, 150000);
    assert.equal(after.days.find((d: any) => d.day === '2026-10-02').revenue, 0);
    const d2 = (await portal(owner.token, 'GET', '/portal/reports/day?date=2026-10-02')).body;
    assert.deepEqual([d2.revenue, d2.refunds], [0, 150000]);
  });

  test('chi tiết một ngày: mặt hàng đã bán + danh sách đơn (giờ VN, bỏ đơn huỷ)', async () => {
    const d1 = (await portal(owner.token, 'GET', '/portal/reports/day?date=2026-10-01')).body;
    assert.deepEqual([d1.revenue, d1.orderCount], [500000, 2]);
    assert.deepEqual(d1.items, [
      { name: 'RAM 16GB', qty: 2, revenue: 300000 },
      { name: 'Cáp HDMI', qty: 4, revenue: 200000 },
    ]);
    assert.deepEqual(
      d1.orders.map((o: any) => [o.code, o.total, o.itemCount, o.method]),
      [
        ['HD261001010001', 300000, 1, 'cash'],
        ['HD261001010002', 200000, 1, 'vietqr'],
      ],
    );
    const d2 = (await portal(owner.token, 'GET', '/portal/reports/day?date=2026-10-02')).body;
    assert.deepEqual(d2.items.map((i: any) => i.name), ['RAM 16GB'], 'đơn huỷ (VGA) không tính');
    assert.equal((await portal(otherToken, 'GET', '/portal/reports/day?date=2026-10-01')).body.orderCount, 0);
    assert.equal((await portal(owner.token, 'GET', '/portal/reports/day?date=01-10-2026')).status, 400);
  });

  test('Admin khoá tài khoản → token đang dùng bị chặn ngay; cấp lại mật khẩu', async () => {
    assert.equal((await api('POST', `/admin/owners/${owner.id}/active`, { active: false })).status, 200);
    assert.equal((await portal(owner.token, 'GET', '/portal/me')).status, 401);
    assert.equal((await login(owner.email, 'MatKhauMoi123')).status, 401);
    await api('POST', `/admin/owners/${owner.id}/active`, { active: true });
    const reset = (await api('POST', `/admin/owners/${owner.id}/reset-password`)).body.password;
    const r = await login(owner.email, reset);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.mustChangePassword, true);
  });

  test('chủ shop tạo thu ngân; thu ngân vào cổng chỉ để tải app / đổi mật khẩu', async () => {
    const r = await portal(owner.token, 'POST', '/portal/staff', { email: `zzt-cashier-${Date.now()}@example.com`, name: 'Thu ngân Lan' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    cashier = { email: r.body.email, password: r.body.password, id: r.body.id };
    const list = (await portal(owner.token, 'GET', '/portal/staff')).body;
    assert.equal(list.find((u: any) => u.id === cashier.id).role, 'cashier');
    const l = await portal('', 'POST', '/portal/auth/login', { email: cashier.email, password: cashier.password });
    assert.equal(l.status, 200, JSON.stringify(l.body));
    assert.equal(l.body.user.role, 'cashier');
    assert.equal((await portal(l.body.token, 'GET', '/portal/me')).body.role, 'cashier');
    for (const path of ['/portal/overview', '/portal/staff', '/portal/reports/sales', '/portal/cash-entries'])
      assert.equal((await portal(l.body.token, 'GET', path)).status, 403, path);
    assert.equal((await portal(otherToken, 'POST', `/portal/staff/${cashier.id}/reset-password`)).status, 404, 'shop khác không đụng được');
  });

  let cashierPhone = '';
  test('app bán hàng: thu ngân đăng nhập → tự kích hoạt máy, nhận license; đăng nhập lại cùng máy không tốn thêm suất', async () => {
    const phone = randomUUID();
    cashierPhone = phone;
    const login = (email: string, password: string, deviceId: string) => api('POST', '/pos/login', { email, password, deviceId, machineName: 'Điện thoại Lan', os: 'Android 14' }, false);
    assert.equal((await login(cashier.email, 'sai-mat-khau', phone)).status, 401);
    const r = await login(cashier.email.toUpperCase(), cashier.password, phone);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.tenant.id, tenantId);
    assert.equal(r.body.claims.deviceId, phone);
    assert.deepEqual([r.body.user.role, r.body.user.mustChangePassword], ['cashier', true]);
    const r2 = await login(cashier.email, cashier.password, phone);
    assert.equal(r2.body.claims.terminalNo, r.body.claims.terminalNo, 'cùng máy → cùng số máy');
    const n = (await portal(owner.token, 'GET', '/portal/overview')).body.posInstallations.length;
    assert.equal(n, 2, 'máy desktop cũ + 1 điện thoại');
  });

  test('vượt số máy POS của gói → 409; thu ngân bị khoá → không đăng nhập được', async () => {
    // Shop đang dùng thử gói Nâng cao (tối đa 3 máy): đã có máy desktop + điện thoại → máy thứ 3 được, máy thứ 4 bị chặn
    const third = await api('POST', '/pos/login', { email: cashier.email, password: cashier.password, deviceId: randomUUID() }, false);
    assert.equal(third.status, 200);
    const r = await api('POST', '/pos/login', { email: cashier.email, password: cashier.password, deviceId: randomUUID() }, false);
    assert.equal(r.status, 409);
    assert.match(r.body.error, /tối đa 3 máy POS/);
    assert.equal((await portal(owner.token, 'POST', `/portal/staff/${cashier.id}/active`, { active: false })).status, 200);
    assert.equal((await api('POST', '/pos/login', { email: cashier.email, password: cashier.password, deviceId: randomUUID() }, false)).status, 401);
  });

  test('mạng cửa hàng: kích hoạt máy đầu tiên tự lưu mạng; thu ngân ngoài mạng bị chặn, chủ shop thêm mạng thì vào được', async () => {
    await portal(owner.token, 'POST', `/portal/staff/${cashier.id}/active`, { active: true });
    const nets = (await portal(owner.token, 'GET', '/portal/networks')).body as any[];
    assert.deepEqual(nets.map((n) => [n.ip, n.source]), [['127.0.0.1', 'setup']], 'mạng lúc kích hoạt máy desktop đầu tiên');
    assert.equal((await portal(otherToken, 'GET', '/portal/networks')).body.length, 0, 'shop khác không thấy');

    // Quán đổi sang mạng khác (máy thử chạy ở 127.0.0.1 → coi như thu ngân đang ở ngoài quán)
    assert.equal((await portal(owner.token, 'POST', '/portal/networks', { ip: '203.0.113.7', label: 'Wi-Fi quán' })).status, 201);
    assert.equal((await portal(owner.token, 'POST', '/portal/networks', { ip: '203.0.113.7' })).status, 409);
    assert.equal((await portal(owner.token, 'POST', '/portal/networks', { ip: 'abc' })).status, 400);
    assert.equal((await portal(otherToken, 'DELETE', `/portal/networks/${nets[0].id}`)).status, 404, 'shop khác không xoá được');
    assert.equal((await portal(owner.token, 'DELETE', `/portal/networks/${nets[0].id}`)).status, 200);

    const login = () => api('POST', '/pos/login', { email: cashier.email, password: cashier.password, deviceId: cashierPhone }, false);
    const blocked = await login();
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.error, /mạng của cửa hàng.*IP 127\.0\.0\.1/);
    // Chủ shop đăng nhập ở đâu cũng được, và không tự thêm mạng khi shop đã có mạng
    const ownerPw = (await api('POST', `/admin/owners/${owner.id}/reset-password`)).body.password;
    assert.equal((await api('POST', '/pos/login', { email: owner.email, password: ownerPw, deviceId: cashierPhone }, false)).status, 200);
    assert.equal((await portal(owner.token, 'GET', '/portal/networks')).body.length, 1);

    assert.equal((await portal(owner.token, 'POST', '/portal/networks', { ip: '::ffff:127.0.0.1' })).status, 201);
    assert.equal((await login()).status, 200);
  });

  test('phiếu thu chi thu ngân lập: chủ shop thấy ở cổng, duyệt / từ chối → máy POS kéo về bản đã duyệt', async () => {
    const at = new Date().toISOString();
    const entry = (id: string, extra: Record<string, unknown>) => ({
      id, created_at: at, updated_at: at, deleted_at: null, version: 1, device_id: pushDevice,
      type: 'expense', amount: 80000, category: 'Mua đá', method: 'cash', note: null, occurred_at: at, staff_id: 's1',
      status: 'pending', requested_by: 'Lan', reviewed_by: null, reviewed_at: null, review_note: null, ...extra,
    });
    const e1 = randomUUID();
    const e2 = randomUUID();
    const e3 = randomUUID();
    await pushAs('cash_entries', [entry(e1, {}), entry(e2, { type: 'income', amount: 30000 }), entry(e3, { status: 'approved', requested_by: null })]);

    const list = (await portal(owner.token, 'GET', '/portal/cash-entries')).body;
    assert.deepEqual(list.pending.map((e: any) => e.id).sort(), [e1, e2].sort(), 'chỉ phiếu chờ duyệt');
    assert.equal(list.pending.find((e: any) => e.id === e1).requestedBy, 'Lan');
    assert.equal((await portal(otherToken, 'GET', '/portal/cash-entries')).body.pending.length, 0, 'shop khác không thấy');
    assert.equal((await portal(otherToken, 'POST', `/portal/cash-entries/${e1}/review`, { approve: true })).status, 404);

    assert.equal((await portal(owner.token, 'POST', `/portal/cash-entries/${e1}/review`, { approve: true })).status, 200);
    assert.equal((await portal(owner.token, 'POST', `/portal/cash-entries/${e1}/review`, { approve: true })).status, 409, 'duyệt rồi');
    assert.equal((await portal(owner.token, 'POST', `/portal/cash-entries/${e2}/review`, { approve: false })).status, 400, 'từ chối phải có lý do');
    assert.equal((await portal(owner.token, 'POST', `/portal/cash-entries/${e2}/review`, { approve: false, note: 'Không có hoá đơn' })).status, 200);

    const after = (await portal(owner.token, 'GET', '/portal/cash-entries')).body;
    assert.equal(after.pending.length, 0);
    assert.deepEqual(after.reviewed.map((e: any) => [e.id, e.status]).sort(), [[e1, 'approved'], [e2, 'rejected']].sort());

    // Máy POS (cả máy đã đẩy phiếu) kéo về bản do cổng ghi: version tăng, máy áp đè bản cũ
    const pulled = (await pullAs()).rows.filter((r: any) => r.entity === 'cash_entries' && [e1, e2].includes(r.data.id));
    const byId = Object.fromEntries(pulled.map((r: any) => [r.data.id, r.data]));
    assert.deepEqual([byId[e1].status, byId[e1].version, byId[e1].device_id, byId[e1].reviewed_by], ['approved', 2, 'portal', 'Anh Minh']);
    assert.deepEqual([byId[e2].status, byId[e2].review_note], ['rejected', 'Không có hoá đơn']);
  });
});

describe('Tin nhắn Zalo ZNS tới chủ shop', () => {
  let tenantId = '';
  const list = async () => (await api('GET', `/admin/notifications?tenantId=${tenantId}`)).body as any[];
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return await db.query(sql, params);
    } finally {
      await db.end();
    }
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTZNS', name: 'Shop Nhắn Tin', phone: '0912 345 678' })).body.id;
  });

  test('chuẩn hoá số điện thoại cho ZNS', () => {
    assert.equal(toZnsPhone('0912 345 678'), '84912345678');
    assert.equal(toZnsPhone('+84 38 123 4567'), '84381234567');
    assert.equal(toZnsPhone('028 3822 1234'), null); // máy bàn
    assert.equal(toZnsPhone(null), null);
  });

  test('thu đủ hoá đơn → tin cảm ơn; trả lại cùng hoá đơn không tạo tin trùng', async () => {
    const plans = (await api('GET', '/admin/plans')).body;
    const inv = (await api('POST', `/admin/tenants/${tenantId}/subscription`, { planId: plans.find((p: any) => p.code === 'retail_basic').id, billingCycle: 'monthly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: 1000, method: 'cash' }); // 409 hoá đơn đã trả
    const n = (await list()).filter((x) => x.template === 'payment_thanks');
    assert.equal(n.length, 1);
    assert.equal(n[0].phone, '84912345678');
    assert.equal(n[0].status, 'queued');
    assert.match(n[0].preview, new RegExp(`Shop Nhắn Tin: đã nhận 99\\.000đ cho hoá đơn ${inv.code}`));
  });

  test('job gia hạn → tin nhắc; quá hạn → tin báo quá hạn (mỗi mốc một lần)', async () => {
    await su("UPDATE subscriptions SET current_period_start = now() - interval '27 days', current_period_end = now() + interval '3 days' WHERE tenant_id = $1", [tenantId]);
    await withAdmin((db) => createDueRenewals(db));
    await withAdmin((db) => createDueRenewals(db));
    assert.equal((await list()).filter((x) => x.template === 'renewal_reminder').length, 1);

    await su("UPDATE subscriptions SET current_period_start = now() - interval '32 days', current_period_end = now() - interval '2 days' WHERE tenant_id = $1", [tenantId]);
    await withAdmin((db) => updateTenantStatuses(db));
    await withAdmin((db) => updateTenantStatuses(db));
    const overdue = (await list()).filter((x) => x.template === 'overdue');
    assert.equal(overdue.length, 1);
    assert.match(overdue[0].preview, /đang ân hạn/);
  });

  test('chưa cấu hình Zalo → tin chuyển "bỏ qua", Admin vẫn xem được nội dung', async () => {
    const r = await sendQueued(200);
    assert.ok(r.skipped >= 3);
    const rows = await list();
    assert.ok(rows.every((x) => x.status === 'skipped' && x.error === 'Chưa cấu hình Zalo ZNS'));
    assert.deepEqual((await api('GET', '/admin/notifications/config')).body.configured, false);
  });

  test('đã cấu hình (Zalo giả lập): làm mới token, gửi thành công, lỗi thì thử lại tối đa 3 lần', async () => {
    const saved = (await su("SELECT * FROM integration_tokens WHERE name = 'zalo_oa'")).rows[0];
    const keep = { ...config };
    Object.assign(config, { ZALO_APP_ID: 'app1', ZALO_APP_SECRET: 'sec', ZALO_REFRESH_TOKEN: 'r0', ZNS_TEMPLATE_PAID: 'T1', ZNS_TEMPLATE_RENEWAL: 'T2', ZNS_TEMPLATE_OVERDUE: '' });
    const calls: { url: string; body: any; headers: any }[] = [];
    let failSend = false;
    setNotifyHttp((async (url: any, init: any) => {
      const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init.body);
      calls.push({ url: String(url), body, headers: init.headers });
      if (String(url).includes('oauth')) return new Response(JSON.stringify({ access_token: 'a1', refresh_token: 'r1', expires_in: '90000' }));
      if (failSend) return new Response(JSON.stringify({ error: -124, message: 'Số điện thoại không hợp lệ' }));
      return new Response(JSON.stringify({ error: 0, message: 'Success', data: { msg_id: `m-${body.tracking_id}` } }));
    }) as typeof fetch);
    try {
      await su("DELETE FROM integration_tokens WHERE name = 'zalo_oa'");
      const ids = (await list()).map((x) => x.id);
      for (const id of ids) assert.equal((await api('POST', `/admin/notifications/${id}/retry`)).status, 200);

      const r = await sendQueued(200);
      assert.equal(r.sent, 2); // cảm ơn + nhắc gia hạn
      assert.equal(r.skipped, 1); // quá hạn: chưa có ID mẫu
      const oauth = calls.filter((c) => c.url.includes('oauth'));
      assert.equal(oauth.length, 1);
      assert.deepEqual([oauth[0]!.body.refresh_token, oauth[0]!.headers.secret_key], ['r0', 'sec']);
      const send = calls.find((c) => c.url.includes('message/template'))!;
      assert.equal(send.headers.access_token, 'a1');
      assert.equal(send.body.phone, '84912345678');
      assert.ok(send.body.template_data.shop_name);
      const tok = (await su("SELECT refresh_token FROM integration_tokens WHERE name = 'zalo_oa'")).rows[0];
      assert.equal(tok.refresh_token, 'r1', 'refresh token xoay vòng được lưu lại');

      // Lỗi từ Zalo: 3 lần thì dừng, token còn hạn thì không làm mới lại
      const sent = (await list()).find((x) => x.status === 'sent');
      assert.equal((await api('POST', `/admin/notifications/${sent.id}/retry`)).status, 409);
      const overdue = (await list()).find((x) => x.template === 'overdue');
      config.ZNS_TEMPLATE_OVERDUE = 'T3';
      await api('POST', `/admin/notifications/${overdue.id}/retry`);
      failSend = true;
      for (let i = 0; i < 3; i++) await sendQueued(200);
      const after = (await list()).find((x) => x.id === overdue.id);
      assert.deepEqual([after.status, after.attempts], ['failed', 3]);
      assert.match(after.error, /-124/);
      assert.equal(calls.filter((c) => c.url.includes('oauth')).length, 1);
    } finally {
      setNotifyHttp(null);
      Object.assign(config, keep);
      await su("DELETE FROM integration_tokens WHERE name = 'zalo_oa'");
      if (saved)
        await su('INSERT INTO integration_tokens (name, access_token, refresh_token, expires_at) VALUES ($1, $2, $3, $4)', [
          saved.name,
          saved.access_token,
          saved.refresh_token,
          saved.expires_at,
        ]);
    }
  });

  test('nội dung SMS bỏ dấu tiếng Việt', () => {
    assert.equal(toSmsText('Shop Đông: đã nhận 99.000đ → cảm ơn'), 'Shop Dong: da nhan 99.000d -> cam on');
  });

  describe('SMS dự phòng (eSMS giả lập)', () => {
    const keep = { ...config };
    const esms: any[] = [];
    let znsFail = true;
    before(() => {
      Object.assign(config, { ESMS_API_KEY: 'ek', ESMS_SECRET_KEY: 'es', ESMS_BRANDNAME: 'POSTEST', ESMS_SANDBOX: true });
      setNotifyHttp((async (url: any, init: any) => {
        const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init.body);
        if (String(url).includes('esms.vn')) {
          esms.push(body);
          return new Response(JSON.stringify({ CodeResult: '100', SMSID: `sms-${body.RequestId}` }));
        }
        if (String(url).includes('oauth')) return new Response(JSON.stringify({ access_token: 'a1', refresh_token: 'r1', expires_in: '90000' }));
        return new Response(JSON.stringify(znsFail ? { error: -118, message: 'Tài khoản Zalo không tồn tại' } : { error: 0, data: { msg_id: 'z' } }));
      }) as typeof fetch);
    });
    after(async () => {
      setNotifyHttp(null);
      Object.assign(config, keep);
      await su("DELETE FROM integration_tokens WHERE name = 'zalo_oa'");
    });

    test('ZNS lỗi hẳn 3 lần → thêm tin SMS cùng nội dung, gửi qua eSMS (không dấu, SĐT 0…, chống trùng bằng RequestId)', async () => {
      Object.assign(config, { ZALO_APP_ID: 'app1', ZALO_APP_SECRET: 'sec', ZALO_REFRESH_TOKEN: 'r0', ZNS_TEMPLATE_OVERDUE: 'T3' });
      await su("DELETE FROM integration_tokens WHERE name = 'zalo_oa'");
      const overdue = (await list()).find((x) => x.template === 'overdue' && x.channel === 'zns');
      assert.equal((await api('POST', `/admin/notifications/${overdue.id}/retry`)).status, 200);
      for (let i = 0; i < 3; i++) await sendQueued(200);
      const rows = (await list()).filter((x) => x.template === 'overdue');
      assert.equal(rows.find((x) => x.channel === 'zns').status, 'failed');
      const sms = rows.find((x) => x.channel === 'sms');
      assert.ok(sms, 'đã tạo tin SMS dự phòng');
      assert.equal(sms.status, 'queued');
      assert.equal(esms.length, 0, 'SMS gửi ở lượt sau, không gửi ngay');

      await sendQueued(200);
      assert.equal(esms.length, 1);
      assert.deepEqual(
        { Phone: esms[0].Phone, SmsType: esms[0].SmsType, Brandname: esms[0].Brandname, Sandbox: esms[0].Sandbox, RequestId: esms[0].RequestId },
        { Phone: '0912345678', SmsType: '2', Brandname: 'POSTEST', Sandbox: '1', RequestId: sms.id },
      );
      assert.match(esms[0].Content, /^Shop Nhan Tin: goi phan mem POS da het han/);
      assert.equal((await list()).find((x) => x.id === sms.id).status, 'sent');

      // Lỗi ZNS lần nữa của cùng tin không tạo SMS trùng
      await api('POST', `/admin/notifications/${overdue.id}/retry`);
      for (let i = 0; i < 3; i++) await sendQueued(200);
      assert.equal((await list()).filter((x) => x.template === 'overdue' && x.channel === 'sms').length, 1);
    });

    test('chưa cấu hình Zalo nhưng có SMS → tin chuyển thẳng sang SMS', async () => {
      Object.assign(config, { ZALO_APP_ID: '', ZALO_APP_SECRET: '', ZALO_REFRESH_TOKEN: '' });
      await withAdmin((db) => enqueueNotification(db, { tenantId, template: 'payment_thanks', params: { invoice_code: 'INV000000001', amount: 1000, period_end: '01/01/2027' }, dedupeKey: `zzt-sms-${randomUUID()}` }));
      const before = esms.length;
      const r = await sendQueued(200);
      assert.equal(r.sent, 1);
      assert.equal(esms.length, before + 1);
      const row = (await list()).find((x) => x.preview.includes('INV000000001'));
      assert.deepEqual([row.channel, row.status], ['sms', 'sent']);
      assert.equal((await api('GET', '/admin/notifications/config')).body.sms, true);
    });
  });
});

describe('API công khai', () => {
  test('bảng giá: không cần đăng nhập, chỉ cột công khai, bán lẻ trước', async () => {
    const r = await api('GET', '/public/plans', undefined, false);
    assert.equal(r.status, 200);
    assert.ok(r.body.length >= 4);
    assert.equal(r.body[0].vertical, 'retail');
    assert.deepEqual(Object.keys(r.body[0]).sort(), ['code', 'description', 'features', 'limits', 'name', 'priceMonthly', 'priceSemiannual', 'priceYearly', 'vertical']);
    assert.equal(r.body.find((p: any) => p.code === 'retail_basic').priceYearly, 990000);
  });

  test('bản cập nhật desktop: phục vụ latest.yml từ UPDATES_DIR, không cache, không liệt kê thư mục', async () => {
    writeFileSync(join(config.UPDATES_DIR, 'latest.yml'), 'version: 9.9.9\n');
    const yml = await fetch(base + '/updates/latest.yml');
    assert.equal(yml.status, 200);
    assert.equal(yml.headers.get('cache-control'), 'no-cache');
    assert.equal(await yml.text(), 'version: 9.9.9\n');
    assert.equal((await fetch(base + '/updates/')).status, 404);
    assert.equal((await fetch(base + '/updates/khong-co.exe')).status, 404);
  });

  test('bản cập nhật APK: android/latest.json không cache, file .apk đúng kiểu để Android cài', async () => {
    mkdirSync(join(config.UPDATES_DIR, 'android'), { recursive: true });
    writeFileSync(join(config.UPDATES_DIR, 'android', 'latest.json'), '{"version":"9.9.9","minVersion":"0.0.0","file":"pos-banhang-9.9.9.apk"}');
    writeFileSync(join(config.UPDATES_DIR, 'android', 'pos-banhang-9.9.9.apk'), 'PK');
    const j = await fetch(base + '/updates/android/latest.json', { headers: { origin: 'https://localhost' } });
    assert.equal(j.headers.get('cache-control'), 'no-cache');
    assert.equal(j.headers.get('access-control-allow-origin'), '*'); // app APK chạy ở https://localhost
    assert.equal((await j.json()).version, '9.9.9');
    const apk = await fetch(base + '/updates/android/pos-banhang-9.9.9.apk');
    assert.equal(apk.headers.get('content-type'), 'application/vnd.android.package-archive');
  });
});

describe('Nhập kho thiết bị theo số lượng (chưa có serial)', () => {
  let modelId = '';

  before(async () => {
    modelId = (await api('POST', '/admin/device-models', { type: 'cash_drawer', brand: 'ZZT Két', model: `K-${randomUUID().slice(0, 6)}`, costPrice: 400000 })).body.id;
  });

  test('nhập 3 máy theo số lượng → 3 mã tạm KSN- khác nhau, tồn kho tăng 3', async () => {
    const r = await api('POST', '/admin/devices/bulk', { modelId, qty: 3, costPrice: 420000 });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.created, 3);
    const list = (await api('GET', `/admin/devices?modelId=${modelId}`)).body as any[];
    assert.equal(list.length, 3);
    assert.equal(new Set(list.map((d) => d.serial)).size, 3);
    for (const d of list) {
      assert.match(d.serial, /^KSN-\d{6}-[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(d.costPrice, 420000);
    }
    const m = ((await api('GET', '/admin/device-models?type=cash_drawer')).body as any[]).find((x) => x.id === modelId);
    assert.equal(m.inStock, 3);
  });

  test('gửi cả serial lẫn số lượng / không gửi gì → 400', async () => {
    assert.equal((await api('POST', '/admin/devices/bulk', { modelId, qty: 1, serials: ['ZZABC123'] })).status, 400);
    assert.equal((await api('POST', '/admin/devices/bulk', { modelId })).status, 400);
  });

  test('đổi mã tạm sang serial thật; trùng serial → 409; serial thật không được bắt đầu KSN-', async () => {
    const [a, b] = (await api('GET', `/admin/devices?modelId=${modelId}`)).body as any[];
    const real = `ZZREAL${Date.now()}`;
    const r = await api('PATCH', `/admin/devices/${a.id}/serial`, { serial: real.toLowerCase() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.serial, real);
    assert.equal((await api('PATCH', `/admin/devices/${b.id}/serial`, { serial: real })).status, 409);
    assert.equal((await api('PATCH', `/admin/devices/${b.id}/serial`, { serial: 'KSN-111111-AAAAA' })).status, 400);
    const ev = (await api('GET', `/admin/devices/${a.id}`)).body.events as any[];
    assert.ok(ev.some((e) => e.note === `Đổi serial ${a.serial} → ${real}`));
  });
});

describe('Danh mục thiết bị & vật tư (giấy in, tem, phụ kiện)', () => {
  let tenantId = '';
  let paperId = '';
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTSUP', name: 'Shop Vật Tư' })).body.id;
  });

  test('vật tư mặc định tính theo số lượng; lọc theo nhóm / loại / tồn kho', async () => {
    const r = await api('POST', '/admin/device-models', {
      type: 'paper', brand: 'ZZT Hanel', model: 'Giấy K80 Ø45', unit: 'cuộn', costPrice: 9000, salePrice: 15000, warrantyMonths: 0,
      description: 'Giấy in nhiệt 80mm',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    paperId = r.body.id;
    assert.equal(r.body.tracking, 'quantity');
    assert.equal(r.body.unit, 'cuộn');
    assert.equal(r.body.inStock, 0);

    // DB dev có thể có sẵn hàng mẫu cùng tên → chỉ kiểm mặt hàng thử có trong kết quả và mọi kết quả đúng nhóm
    const supplies = (await api('GET', '/admin/device-models?group=supply&search=k80%20%C3%B845')).body as any[];
    assert.ok(supplies.some((m) => m.id === paperId));
    assert.ok(supplies.every((m) => m.tracking === 'quantity'));
    assert.ok(!((await api('GET', '/admin/device-models?group=device')).body as any[]).some((m) => m.id === paperId));
    assert.ok(((await api('GET', '/admin/device-models?type=paper&stock=out')).body as any[]).some((m) => m.id === paperId));
    assert.equal((await api('GET', '/admin/device-models?type=karaoke')).status, 400);

    // Vật tư không nhập theo serial
    assert.equal((await api('POST', '/admin/devices/bulk', { modelId: paperId, serials: ['ZZPAPER1'] })).status, 409);
  });

  test('nhập kho → tồn tăng, giá nhập cập nhật; bán cho shop → hoá đơn + trừ tồn; bán quá tồn → 409', async () => {
    const s = await api('POST', '/admin/supplies/stock-in', { modelId: paperId, qty: 50, costPrice: 9500, note: 'Lô thử' });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    assert.equal(s.body.stockQty, 50);
    const m = ((await api('GET', '/admin/device-models?type=paper&stock=in')).body as any[]).find((x) => x.id === paperId);
    assert.equal(m.inStock, 50);
    assert.equal(m.costPrice, 9500);

    const sell = await api('POST', '/admin/supplies/sell', { tenantId, items: [{ modelId: paperId, qty: 6 }, { modelId: paperId, qty: 4, price: 14000 }] });
    assert.equal(sell.status, 201, JSON.stringify(sell.body));
    // 2 dòng cùng mặt hàng gộp lại: 10 cuộn, giá sửa tay của dòng sau
    assert.equal(sell.body.invoice.total, 140000);
    assert.equal(sell.body.total, 140000);

    const moves = (await api('GET', `/admin/supplies/moves?tenantId=${tenantId}`)).body as any[];
    assert.deepEqual(moves.map((x) => [x.kind, x.qty, x.unitPrice, x.invoiceCode]), [['sale', -10, 14000, sell.body.invoice.code]]);

    const over = await api('POST', '/admin/supplies/sell', { tenantId, items: [{ modelId: paperId, qty: 41 }], createInvoice: false });
    assert.equal(over.status, 409);
    assert.match(over.body.error, /chỉ còn 40 cuộn/);
    const after = ((await api('GET', '/admin/device-models?type=paper')).body as any[]).find((x) => x.id === paperId);
    assert.equal(after.inStock, 40);
  });

  test('ảnh mặt hàng: tải lên, xem lại cần đăng nhập, đổi ảnh xoá ảnh cũ khỏi danh sách', async () => {
    const up = (body: Buffer) =>
      fetch(`${base}/admin/device-models/${paperId}/image`, { method: 'POST', headers: { 'content-type': 'image/png', authorization: `Bearer ${token}` }, body });
    const r1 = await up(png);
    assert.equal(r1.status, 201);
    const file1 = ((await r1.json()) as any).image as string;
    const get = (f: string, auth = true) => fetch(`${base}/admin/device-models/image/${f}`, { headers: auth ? { authorization: `Bearer ${token}` } : {} });
    assert.equal((await get(file1)).status, 200);
    assert.equal((await get(file1, false)).status, 401);
    const file2 = ((await (await up(png)).json()) as any).image as string;
    assert.notEqual(file1, file2);
    assert.equal((await get(file1)).status, 404);
    assert.equal((await up(Buffer.from('GIF89a......'))).status, 400);
    assert.equal(((await api('GET', '/admin/device-models?type=paper')).body as any[]).find((x) => x.id === paperId).image, file2);
  });
});

describe('Ảnh lắp đặt / bảo hành thiết bị (G+)', () => {
  let deviceId = '';
  // JPEG nhỏ nhất đủ để nhận dạng theo byte đầu
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
  const upload = (id: string, body: Buffer, type = 'image/jpeg', caption = '') =>
    fetch(`${base}/admin/devices/${id}/photos${caption ? `?caption=${encodeURIComponent(caption)}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': type, authorization: `Bearer ${token}` },
      body,
    });

  before(async () => {
    const model = (await api('POST', '/admin/device-models', { type: 'scanner', brand: 'ZZT Photo', model: `P-${randomUUID().slice(0, 6)}` })).body;
    deviceId = (await api('POST', '/admin/devices/bulk', { modelId: model.id, serials: [`ZZP${Date.now()}`] })).body.ids[0];
  });

  test('tải ảnh lên → sự kiện "photo" kèm chú thích, tải lại đúng nội dung', async () => {
    const r = await upload(deviceId, jpeg, 'image/jpeg', 'Lắp tại quầy 1');
    assert.equal(r.status, 201);
    const { file } = (await r.json()) as any;
    assert.match(file, /^[0-9a-f-]{36}\.jpg$/);

    const d = (await api('GET', `/admin/devices/${deviceId}`)).body;
    const ev = d.events.find((e: any) => e.type === 'photo');
    assert.deepEqual([ev.note, ev.photos], ['Lắp tại quầy 1', [file]]);

    const img = await fetch(`${base}/admin/devices/${deviceId}/photos/${file}`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(img.status, 200);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), jpeg);
  });

  test('không phải ảnh → 400; ảnh của máy khác / tên lạ → 404; chưa đăng nhập → 401', async () => {
    assert.equal((await upload(deviceId, Buffer.from('not an image at all'))).status, 400);
    assert.equal((await upload(deviceId, Buffer.from('GIF89a......'), 'image/png')).status, 400);
    assert.equal((await upload(randomUUID(), jpeg)).status, 404);
    const file = ((await (await upload(deviceId, jpeg)).json()) as any).file;
    const other = (await api('GET', '/admin/devices?limit=1&status=in_stock')).body.find((x: any) => x.id !== deviceId);
    if (other) assert.equal((await fetch(`${base}/admin/devices/${other.id}/photos/${file}`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
    assert.equal((await fetch(`${base}/admin/devices/${deviceId}/photos/..%2F..%2F.env`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
    assert.equal((await fetch(`${base}/admin/devices/${deviceId}/photos/${file}`)).status, 401);
  });
});

describe('Tài khoản kỹ thuật viên (G+)', () => {
  const email = `zzt-tech-${Date.now()}@test.local`;
  let techId = '';
  let password = '';
  const as = async (tok: string, method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: body && JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  const login = async (pw: string) => {
    const r = await api('POST', '/admin/auth/login', { email, password: pw }, false);
    return r.status === 200 ? (r.body.token as string) : null;
  };

  test('Admin tạo tài khoản kỹ thuật viên → mật khẩu tạm hiện 1 lần; trùng email → 409', async () => {
    const r = await api('POST', '/admin/users', { email, name: 'KTV Hùng', role: 'technician' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    ({ id: techId, password } = r.body);
    assert.equal(password.length, 10);
    assert.equal((await api('POST', '/admin/users', { email: email.toUpperCase(), name: 'x' })).status, 409);
    const list = (await api('GET', '/admin/users')).body;
    assert.equal(list.find((u: any) => u.id === techId).role, 'technician');
  });

  test('kỹ thuật viên chỉ dùng được API thiết bị', async () => {
    const tok = (await login(password))!;
    assert.ok(tok);
    assert.equal((await as(tok, 'GET', '/admin/devices?limit=5')).status, 200);
    assert.equal((await as(tok, 'GET', '/admin/devices/alerts')).status, 200);
    for (const path of ['/admin/tenants', '/admin/overview', '/admin/payment-stats', '/admin/invoices', '/admin/plans', '/admin/notifications', '/admin/users', '/admin/holidays']) {
      assert.equal((await as(tok, 'GET', path)).status, 403, path);
    }
    assert.equal((await as(tok, 'POST', '/admin/devices/bulk', { modelId: randomUUID(), serials: ['ZZX1'] })).status, 403);
  });

  test('đổi mật khẩu của mình; Admin cấp lại mật khẩu; khoá tài khoản → không đăng nhập được', async () => {
    const tok = (await login(password))!;
    assert.equal((await as(tok, 'POST', '/admin/auth/password', { current: 'sai-mat-khau', next: 'MatKhauMoi123' })).status, 400);
    assert.equal((await as(tok, 'POST', '/admin/auth/password', { current: password, next: 'MatKhauMoi123' })).status, 200);
    assert.ok(await login('MatKhauMoi123'));

    const reset = (await api('POST', `/admin/users/${techId}/reset-password`)).body.password;
    assert.ok(await login(reset));

    assert.equal((await api('POST', `/admin/users/${techId}/active`, { active: false })).status, 200);
    assert.equal(await login(reset), null);
    const me = (await api('GET', '/admin/auth/me')).body.id;
    assert.equal((await api('POST', `/admin/users/${me}/active`, { active: false })).status, 409, 'không tự khoá mình');
  });
});

describe('Tổng quan Admin', () => {
  test('MRR quy đổi theo tháng, tiền đã thu tháng này, shop sắp hết hạn', async () => {
    const before = (await api('GET', '/admin/overview')).body;
    const plans = (await api('GET', '/admin/plans')).body;
    const basic = plans.find((p: any) => p.code === 'retail_basic');

    // Gói năm 990.000đ → MRR +82.500đ; gói tháng chưa trả tiền → không tính MRR
    const paid = (await api('POST', '/admin/tenants', { code: 'ZZTMRR1', name: 'Shop MRR năm' })).body.id;
    const inv = (await api('POST', `/admin/tenants/${paid}/subscription`, { planId: basic.id, billingCycle: 'yearly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    const unpaid = (await api('POST', '/admin/tenants', { code: 'ZZTMRR2', name: 'Shop chưa trả' })).body.id;
    await api('POST', `/admin/tenants/${unpaid}/subscription`, { planId: basic.id, billingCycle: 'monthly' });

    const r = await api('GET', '/admin/overview');
    assert.equal(r.status, 200);
    assert.equal(r.body.mrr - before.mrr, Math.round(basic.priceYearly / 12));
    assert.equal(r.body.payingTenants - before.payingTenants, 1);
    assert.equal(r.body.revenue.thisMonth - before.revenue.thisMonth, inv.total);
    assert.equal(r.body.openInvoices.count - before.openInvoices.count, 1);
    assert.equal(r.body.openInvoices.amount - before.openInvoices.amount, basic.priceMonthly);

    // Đẩy hạn gói về 3 ngày nữa → vào danh sách sắp hết hạn
    await withAdmin((db) => db.query("UPDATE subscriptions SET current_period_end = now() + interval '3 days' WHERE tenant_id = $1 AND status = 'active'", [paid]));
    const soon = (await api('GET', '/admin/overview')).body.expiring.find((e: any) => e.tenantId === paid);
    assert.ok(soon, 'shop sắp hết hạn phải có trong danh sách');
    assert.equal(soon.code, 'ZZTMRR1');
    assert.equal(soon.hasOpenInvoice, false);
  });

  test('lọc theo gói: số liệu và biểu đồ 12 tháng chỉ tính shop / hoá đơn của gói đó', async () => {
    const plans = (await api('GET', '/admin/plans')).body;
    const basic = plans.find((p: any) => p.code === 'retail_basic');
    const pro = plans.find((p: any) => p.code === 'retail_pro');
    const before = (await api('GET', '/admin/overview?plan=retail_pro')).body;
    const beforeBasic = (await api('GET', '/admin/overview?plan=retail_basic')).body;

    const id = (await api('POST', '/admin/tenants', { code: 'ZZTPLAN1', name: 'Shop gói Nâng cao' })).body.id;
    const inv = (await api('POST', `/admin/tenants/${id}/subscription`, { planId: pro.id, billingCycle: 'monthly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });

    const r = (await api('GET', '/admin/overview?plan=retail_pro')).body;
    assert.equal(r.plan, 'retail_pro');
    assert.ok(r.plans.some((p: any) => p.id === basic.id), 'danh sách gói để làm bộ lọc');
    assert.equal(r.mrr - before.mrr, pro.priceMonthly);
    assert.equal(r.revenue.thisMonth - before.revenue.thisMonth, inv.total);
    assert.equal(r.revenue.newTenants - before.revenue.newTenants, 1);
    assert.equal(r.trend.months.length, 12);
    const thisMonth = r.trend.months.at(-1);
    const paidNow = r.trend.revenue.find((x: any) => x.month === thisMonth && x.planId === pro.id);
    assert.ok(paidNow && paidNow.value >= inv.total);
    assert.ok(r.trend.revenue.every((x: any) => x.planId === pro.id), 'chỉ còn dòng của gói đang lọc');
    assert.ok(r.mrrByPlan.every((x: any) => x.planId === pro.id));

    // Gói khác không bị ảnh hưởng; mã gói lạ → không lọc
    const rb = (await api('GET', '/admin/overview?plan=retail_basic')).body;
    assert.equal(rb.mrr, beforeBasic.mrr);
    assert.equal(rb.revenue.newTenants, beforeBasic.revenue.newTenants);
    const all = (await api('GET', '/admin/overview?plan=khong_co')).body;
    assert.equal(all.plan, null);
    assert.ok(all.mrr >= r.mrr);
  });

  test('chưa đăng nhập → 401', async () => {
    assert.equal((await api('GET', '/admin/overview', undefined, false)).status, 401);
  });
});

describe('Chống spam theo IP (route công khai / đăng nhập)', () => {
  const login = (ip: string | null) =>
    fetch(base + '/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ip ? { 'x-client-ip': ip } : {}) },
      body: JSON.stringify({ email: 'khong-co@zzt.test', password: 'sai-mat-khau' }),
    });

  after(() => {
    authRateLimit.setLimit(20);
    publicRateLimit.setLimit(600);
  });

  test('đăng nhập quá ngưỡng / IP khách → 429 + Retry-After; IP khác và lượt server web tự gọi không bị ảnh hưởng', async () => {
    authRateLimit.setLimit(3);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await login('203.0.113.7')).status);
    assert.deepEqual(statuses, [401, 401, 401, 429]);
    const blocked = await login('203.0.113.7');
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.equal((await login('203.0.113.8')).status, 401);
    // Server web render trang (không kèm IP khách) → không tính, không chặn
    assert.equal((await login(null)).status, 401);
  });

  test('route công khai quá ngưỡng / IP → 429', async () => {
    publicRateLimit.setLimit(2);
    const get = () => fetch(base + '/public/plans', { headers: { 'x-client-ip': '203.0.113.20' } }).then((r) => r.status);
    assert.deepEqual([await get(), await get(), await get()], [200, 200, 429]);
    publicRateLimit.setLimit(600);
  });

  test('body route công khai tối đa 64 KB → 413', async () => {
    const res = await fetch(base + '/public/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'ZZT Lớn', phone: '0900000000', message: 'x'.repeat(70_000) }),
    });
    assert.equal(res.status, 413);
  });
});


describe('Thống kê thanh toán của shop (Admin)', () => {
  /** Ghi thẳng đơn + payment như máy POS đã đồng bộ lên. */
  async function seedOrder(tenantId: string, at: string, pays: { method: string; amount: number; status?: string }[], orderStatus = 'paid') {
    const oid = randomUUID();
    await withAdmin(async (db) => {
      const put = (entity: string, id: string, data: object) =>
        db.query("INSERT INTO sync_records (tenant_id, entity, id, data, updated_at, version, device_id) VALUES ($1, $2, $3, $4, now(), 1, 'dev-test')", [
          tenantId,
          entity,
          id,
          JSON.stringify({ id, created_at: at, ...data }),
        ]);
      await put('orders', oid, { status: orderStatus, total: pays.reduce((s, p) => s + p.amount, 0) });
      for (const p of pays) await put('payments', randomUUID(), { order_id: oid, method: p.method, amount: p.amount, status: p.status ?? 'confirmed' });
    });
  }

  test('xếp shop theo lượt chuyển khoản, lọc khoảng ngày / tối thiểu / tìm kiếm / hình thức', async () => {
    const a = (await api('POST', '/admin/tenants', { code: 'ZZTPAY1', name: 'Shop CK nhiều' })).body.id;
    const b = (await api('POST', '/admin/tenants', { code: 'ZZTPAY2', name: 'Shop CK ít' })).body.id;
    const day = '2031-03-15T03:00:00Z';
    for (let i = 0; i < 3; i++) await seedOrder(a, day, [{ method: 'vietqr', amount: 100_000 }]);
    await seedOrder(a, day, [{ method: 'cash', amount: 50_000 }]);
    await seedOrder(b, day, [
      { method: 'vietqr', amount: 500_000 },
      { method: 'cash', amount: 10_000 },
    ]);
    // Không tính: payment chưa xác nhận, đơn huỷ, ngoài khoảng ngày
    await seedOrder(b, day, [{ method: 'vietqr', amount: 999, status: 'pending' }]);
    await seedOrder(b, day, [{ method: 'vietqr', amount: 999 }], 'cancelled');
    await seedOrder(b, '2031-04-02T03:00:00Z', [{ method: 'vietqr', amount: 999 }]);

    const get = (q: string) => api('GET', `/admin/payment-stats?from=2031-03-01&to=2031-03-31&search=ZZTPAY&${q}`);
    const r = await get('');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-total-count'), '2');
    assert.deepEqual(
      r.body.rows.map((x: any) => [x.code, x.count, x.amount, x.allCount]),
      [
        ['ZZTPAY1', 3, 300_000, 4],
        ['ZZTPAY2', 1, 500_000, 2],
      ],
    );
    assert.equal(r.body.rows[0].share, 75);
    assert.deepEqual(r.body.summary, { shops: 2, count: 4, amount: 800_000 });

    assert.deepEqual((await get('sort=amount')).body.rows.map((x: any) => x.code), ['ZZTPAY2', 'ZZTPAY1']);
    assert.deepEqual((await get('minCount=2')).body.rows.map((x: any) => x.code), ['ZZTPAY1']);
    assert.deepEqual((await get('method=cash')).body.rows.map((x: any) => [x.code, x.count]), [
      ['ZZTPAY1', 1],
      ['ZZTPAY2', 1],
    ]);
    assert.equal((await get('method=all')).body.summary.count, 6);
    const page2 = (await get('limit=1&offset=1')).body;
    assert.equal(page2.rows[0].code, 'ZZTPAY2');
    assert.equal(page2.summary.shops, 2);
    assert.equal((await api('GET', '/admin/payment-stats?from=2031-03-31&to=2031-03-01')).status, 400);
  });

  test('chưa đăng nhập → 401', async () => {
    assert.equal((await api('GET', '/admin/payment-stats?from=2031-03-01&to=2031-03-31', undefined, false)).status, 401);
  });
});

describe('Tính năng theo gói: webhook ngân hàng', () => {
  test('gói Bình dân (không có bankWebhook) → máy POS không nhận tiền vào để tự xác nhận', async () => {
    const id = (await api('POST', '/admin/tenants', { code: 'ZZTBASIC', name: 'Shop Gói Rẻ' })).body.id;
    const act = (await api('POST', `/admin/tenants/${id}/activation-codes`)).body.code;
    const device = randomUUID();
    const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
    const plans = (await api('GET', '/admin/plans')).body;
    const inv = (await api('POST', `/admin/tenants/${id}/subscription`, { planId: plans.find((p: any) => p.code === 'retail_basic').id, billingCycle: 'monthly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    const key = (await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey;
    await fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${key}` },
      body: JSON.stringify({ id: `basic-${Date.now()}`, transactionDate: '2026-10-03 18:00:00', content: 'HD261003010001', transferType: 'in', transferAmount: 50000 }),
    });
    const r = await fetch(`${base}/pos/bank-events?after=0`, { headers: { authorization: `Bearer ${license}`, 'x-device-id': device } }).then((x) => x.json() as any);
    assert.deepEqual(r, { configured: false, allowed: false, events: [] });
  });
});

describe('Thu phí loa đọc tiền: theo tháng / theo lượt', () => {
  let txn = 0;
  const shop = async (code: string, webhook: boolean) => {
    const id = (await api('POST', '/admin/tenants', { code, name: `Shop ${code}` })).body.id as string;
    const key = webhook ? ((await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey as string) : '';
    return { id, key };
  };
  const pay = (key: string, amount: number, extra: Record<string, unknown> = {}) =>
    fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${key}` },
      body: JSON.stringify({ id: `bill-${Date.now()}-${++txn}`, transactionDate: '2026-10-03 18:00:00', content: 'chuyen tien', transferType: 'in', transferAmount: amount, ...extra }),
    }).then((r) => r.json() as Promise<any>);
  const thisMonth = () => withAdmin(async (db) => (await db.query("SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS m")).rows[0].m as string);
  const nextMonth = () => withAdmin(async (db) => (await db.query("SELECT (date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 month')::date::text AS m")).rows[0].m as string);
  const items = (code: string) =>
    withAdmin(async (db) => (await db.query('SELECT it.description, it.qty, it.unit_price::int AS "unitPrice", i.source FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id WHERE i.code = $1', [code])).rows);

  test('theo lượt: mỗi giao dịch tiền vào một lượt (gửi lại / tiền ra không tính), chốt tháng một lần', async () => {
    const a = await shop('ZZTBILLA', true);
    const dup = { id: `bill-dup-${Date.now()}` };
    await pay(a.key, 100000);
    await pay(a.key, 50000, dup);
    await pay(a.key, 50000, dup);
    await pay(a.key, 20000, { transferType: 'out' });
    await pay(a.key, 70000);

    const none = (await api('GET', `/admin/tenants/${a.id}/bank-billing`)).body;
    assert.equal(none.mode, null);
    assert.equal(none.uses, 3);

    assert.equal((await api('PUT', `/admin/tenants/${a.id}/bank-billing`, { mode: 'per_use', monthlyFee: -1, perUseFee: 500 })).status, 400);
    const set = await api('PUT', `/admin/tenants/${a.id}/bank-billing`, { mode: 'per_use', monthlyFee: 99000, perUseFee: 500 });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal(set.body.mode, 'per_use'); // lần đầu đặt → áp ngay
    assert.equal(set.body.estimate, 1500);

    const month = await thisMonth();
    const code = await withAdmin((db) => closeBankAddonMonth(db, a.id, month));
    assert.ok(code);
    const [line] = await items(code!);
    assert.equal(line.qty, 3);
    assert.equal(line.unitPrice, 500);
    assert.equal(line.source, 'auto');
    assert.match(line.description, /theo lượt \(3 giao dịch tiền vào\)/);
    assert.equal(await withAdmin((db) => closeBankAddonMonth(db, a.id, month)), null); // chạy lại không tạo trùng
  });

  test('đổi chế độ khi đang dùng → hẹn từ tháng sau; chọn lại chế độ cũ = huỷ hẹn', async () => {
    const b = await shop('ZZTBILLB', true);
    await api('PUT', `/admin/tenants/${b.id}/bank-billing`, { mode: 'per_use', monthlyFee: 99000, perUseFee: 500 });
    const sw = (await api('PUT', `/admin/tenants/${b.id}/bank-billing`, { mode: 'monthly', monthlyFee: 99000, perUseFee: 500 })).body;
    assert.equal(sw.mode, 'per_use');
    assert.equal(sw.nextMode, 'monthly');
    assert.equal(sw.nextFrom, await nextMonth());

    const back = (await api('PUT', `/admin/tenants/${b.id}/bank-billing`, { mode: 'per_use', monthlyFee: 99000, perUseFee: 500 })).body;
    assert.equal(back.mode, 'per_use');
    assert.equal(back.nextMode, null);

    // Hẹn lại rồi chốt tháng này: tháng này vẫn tính theo lượt (0 lượt → không hoá đơn), tháng sau thành theo tháng
    await api('PUT', `/admin/tenants/${b.id}/bank-billing`, { mode: 'monthly', monthlyFee: 99000, perUseFee: 500 });
    const month = await thisMonth();
    assert.equal(await withAdmin((db) => closeBankAddonMonth(db, b.id, month)), null);
    const after = (await api('GET', `/admin/tenants/${b.id}/bank-billing`)).body;
    assert.equal(after.mode, 'monthly');
    assert.equal(after.nextMode, null);
  });

  test('theo tháng: thu trọn gói khi webhook đang bật; không bật, không có tiền vào → không thu', async () => {
    const c = await shop('ZZTBILLC', true);
    const d = await shop('ZZTBILLD', false);
    for (const s of [c, d]) await api('PUT', `/admin/tenants/${s.id}/bank-billing`, { mode: 'monthly', monthlyFee: 99000, perUseFee: 0 });
    assert.equal((await api('GET', `/admin/tenants/${c.id}/bank-billing`)).body.estimate, 99000);
    const month = await thisMonth();
    const code = await withAdmin((db) => closeBankAddonMonth(db, c.id, month));
    const [line] = await items(code!);
    assert.equal(line.qty, 1);
    assert.equal(line.unitPrice, 99000);
    assert.equal(await withAdmin((db) => closeBankAddonMonth(db, d.id, month)), null);
  });

  test('job chốt tháng trước: shop mới đặt trong tháng này chưa bị tính; thôi thu phí → xoá cài đặt', async () => {
    const e = await shop('ZZTBILLE', true);
    await api('PUT', `/admin/tenants/${e.id}/bank-billing`, { mode: 'monthly', monthlyFee: 99000, perUseFee: 0 });
    const codes = await withAdmin((db) => createDueBankBills(db));
    const mine = await withAdmin(async (db) => (await db.query('SELECT 1 FROM invoices WHERE tenant_id = $1', [e.id])).rowCount);
    assert.equal(mine, 0, `không được tạo hoá đơn: ${codes.join(',')}`);
    assert.equal((await api('DELETE', `/admin/tenants/${e.id}/bank-billing`)).status, 200);
    assert.equal((await api('GET', `/admin/tenants/${e.id}/bank-billing`)).body.mode, null);
  });
});

describe('Thống kê lượt tiền vào theo ngày / tuần / tháng (Admin)', () => {
  test('một shop và mọi shop: kỳ trống hiện 0, tháng đã chốt kèm hoá đơn; khoảng sai → 400', async () => {
    const id = (await api('POST', '/admin/tenants', { code: 'ZZTUSAGE', name: 'Shop Đếm Lượt' })).body.id;
    const key = (await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey;
    for (const amount of [10000, 20000, 30000]) {
      await fetch(base + '/webhooks/sepay/shop', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Apikey ${key}` },
        body: JSON.stringify({ id: `usage-${randomUUID()}`, transactionDate: '2026-10-28 09:00:00', content: 'ck', transferType: 'in', transferAmount: amount }),
      });
    }
    const today = await withAdmin(async (db) => (await db.query("SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS d")).rows[0].d as string);
    const weekAgo = await withAdmin(async (db) => (await db.query("SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 6)::text AS d")).rows[0].d as string);

    const day = (await api('GET', `/admin/tenants/${id}/bank-usage?group=day&from=${weekAgo}&to=${today}`)).body;
    assert.equal(day.points.length, 7);
    assert.deepEqual([day.points[0].period, day.points[0].uses, day.points[0].amount], [today, 3, 60000]); // mới trước
    assert.equal(day.points[6].uses, 0);

    const week = (await api('GET', `/admin/tenants/${id}/bank-usage?group=week&from=${today}&to=${today}`)).body;
    assert.equal(week.points.length, 1);
    assert.equal(week.points[0].uses, 3);
    assert.equal(new Date(`${week.points[0].period}T00:00:00Z`).getUTCDay(), 1); // tuần bắt đầu thứ Hai

    await api('PUT', `/admin/tenants/${id}/bank-billing`, { mode: 'per_use', monthlyFee: 0, perUseFee: 1000 });
    const m = today.slice(0, 8) + '01';
    const code = await withAdmin((db) => closeBankAddonMonth(db, id, m));
    const month = (await api('GET', `/admin/tenants/${id}/bank-usage?group=month&from=${today}&to=${today}`)).body;
    assert.equal(month.points[0].period, m);
    assert.deepEqual([month.points[0].bill.invoiceCode, month.points[0].bill.total, month.points[0].bill.uses], [code, 3000, 3]);

    const all = await api('GET', `/admin/bank-usage?group=day&from=${today}&to=${today}&search=ZZTUSAGE`);
    assert.equal(all.status, 200, JSON.stringify(all.body));
    assert.equal(all.headers.get('x-total-count'), '1');
    assert.deepEqual([all.body.rows[0].code, all.body.rows[0].uses, all.body.rows[0].mode, all.body.rows[0].perUseFee, all.body.rows[0].source], ['ZZTUSAGE', 3, 'per_use', 1000, 'sepay']);
    assert.ok(all.body.series[0].uses >= 3);

    assert.equal((await api('GET', `/admin/tenants/${id}/bank-usage?group=day&from=${today}&to=${weekAgo}`)).status, 400);
    assert.equal((await api('GET', '/admin/bank-usage?group=day&from=2024-01-01&to=2026-01-01')).status, 400);
  });
});

describe('Nguồn nhận tiền: thông báo app MB trên máy Android', () => {
  const MB = 'TK 03xxx789|GD: +150,000VND 28/10/26 10:15 |SD: 1,234,567VND|ND: NGUYEN VAN A chuyen tien HD2610280001';

  test('tách số tiền + nội dung; tiền ra / thông báo khác → bỏ qua', () => {
    const p = parseBankNotification('Thông báo biến động số dư', MB)!;
    assert.equal(p.amount, 150000);
    assert.equal(p.description, 'NGUYEN VAN A chuyen tien HD2610280001');
    assert.equal(p.accountNumber, '03xxx789');
    assert.equal(classifyDescription(p.description).type, 'pos_order');
    assert.equal(parseBankNotification('x', MB.replace('+150,000', '-150,000')), null);
    assert.equal(parseBankNotification('MB', 'Mã OTP của quý khách là 123456'), null);
    assert.equal(parseBankNotification('t', 'Tài khoản 0123: +50.000 VND. Nội dung: ck HD2610280002')!.amount, 50000);
    // cùng thông báo → cùng mã chống trùng; khác số dư → khác mã
    assert.equal(parseBankNotification('t', MB)!.txnId, parseBankNotification('t', MB)!.txnId);
    assert.notEqual(parseBankNotification('t', MB)!.txnId, parseBankNotification('t', MB.replace('1,234,567', '1,384,567'))!.txnId);
  });

  test('shop chọn nguồn Android: máy POS gửi thông báo → ghi giao dịch, hai máy cùng thông báo chỉ một lượt; SePay key hết tác dụng', async () => {
    const id = (await api('POST', '/admin/tenants', { code: 'ZZTMBNOTI', name: 'Shop MB' })).body.id;
    const plans = (await api('GET', '/admin/plans')).body;
    const planId = plans.find((p: any) => p.features?.bankWebhook).id;
    const inv = (await api('POST', `/admin/tenants/${id}/subscription`, { planId, billingCycle: 'monthly' })).body;
    await api('POST', `/admin/invoices/${inv.id}/payments`, { amount: inv.total, method: 'cash' });
    const devices: { license: string; device: string }[] = [];
    for (let i = 0; i < 2; i++) {
      const act = (await api('POST', `/admin/tenants/${id}/activation-codes`)).body.code;
      const device = randomUUID();
      devices.push({ device, license: (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token });
    }
    const notify = (d: (typeof devices)[number], text: string, pkg = 'com.mbmobile') =>
      fetch(base + '/pos/bank-notify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${d.license}`, 'x-device-id': d.device },
        body: JSON.stringify({ package: pkg, title: 'Thông báo biến động số dư', text, postedAt: Date.now() }),
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

    const key = (await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey;
    assert.equal((await notify(devices[0]!, MB)).status, 409); // đang dùng SePay

    const sw = await api('POST', `/admin/tenants/${id}/bank-webhook/android`);
    assert.equal(sw.status, 200, JSON.stringify(sw.body));
    assert.equal(sw.body.provider, 'android_notify');
    const sepay = await fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${key}` },
      body: JSON.stringify({ id: 'mb-x', transactionDate: '2026-10-28 10:00:00', content: 'x', transferType: 'in', transferAmount: 1000 }),
    });
    assert.equal(sepay.status, 401);

    const r1 = await notify(devices[0]!, MB);
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(r1.body.result, 'recorded');
    assert.equal((await notify(devices[1]!, MB)).body.result, 'duplicate');
    assert.equal((await notify(devices[0]!, 'Mã OTP 123456')).body.result, 'ignored');
    assert.equal((await notify(devices[0]!, MB, 'com.other.app')).status, 400);

    const ev = (await fetch(`${base}/pos/bank-events?after=0`, { headers: { authorization: `Bearer ${devices[1]!.license}`, 'x-device-id': devices[1]!.device } }).then((x) => x.json())) as any;
    assert.equal(ev.configured, true);
    assert.deepEqual(ev.events.map((e: any) => [e.amount, e.orderCode]), [[150000, 'HD2610280001']]);
    assert.equal((await api('GET', `/admin/tenants/${id}/bank-billing`)).body.uses, 1);
  });
});

describe('Chấm công & tính lương (gói Pro)', () => {
  let tenantId = '';
  let owner = '';
  let otherOwner = '';
  let dev: { license: string; device: string };
  let monthly = '';
  let hourly = '';
  const M = '2026-09';

  const call = (token: string, method: string, path: string, body?: unknown, device?: string) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(device ? { 'x-device-id': device } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const pos = (method: string, path: string, body?: unknown) => call(dev.license, method, path, body, dev.device);
  const setPlan = async (tid: string, code: string) => {
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("UPDATE subscriptions SET plan_id = (SELECT id FROM plans WHERE code = $2) WHERE tenant_id = $1 AND status <> 'cancelled'", [tid, code]);
    } finally {
      await db.end();
    }
  };
  const ownerOf = async (tid: string, tag: string) => {
    const email = `zzt-pay-${tag}-${Date.now()}@example.com`;
    const o = await api('POST', `/admin/tenants/${tid}/owners`, { email, name: 'Chủ ' + tag });
    return (await call('', 'POST', '/portal/auth/login', { email, password: o.body.password })).body.token as string;
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTPAY', name: 'Quán Lương' })).body.id;
    const otherId = (await api('POST', '/admin/tenants', { code: 'ZZTPAY2', name: 'Quán Khác' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const device = randomUUID();
    dev = { license: (await api('POST', '/pos/activate', { code, deviceId: device }, false)).body.token, device };
    await setPlan(tenantId, 'retail_pro');
    owner = await ownerOf(tenantId, 'a');
    otherOwner = await ownerOf(otherId, 'b');
  });

  test('gói chưa có tính năng → 403; gói Pro → bật, giới hạn theo maxStaff', async () => {
    await setPlan(tenantId, 'retail_basic');
    assert.equal((await call(owner, 'GET', '/portal/employees')).status, 403);
    assert.equal((await call(owner, 'GET', '/portal/payroll/status')).body.enabled, false);
    await setPlan(tenantId, 'retail_pro');
    const st = (await call(owner, 'GET', '/portal/payroll/status')).body;
    assert.deepEqual([st.enabled, st.maxStaff], [true, 10]);
  });

  test('thêm nhân viên lương tháng / lương giờ, đặt PIN; shop khác không sửa được', async () => {
    const a = await call(owner, 'POST', '/portal/employees', {
      name: 'Lan', position: 'Thu ngân', payType: 'monthly', baseSalary: 6_500_000, allowance: 500_000, standardDays: 26,
    });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    monthly = a.body.id;
    assert.equal(a.body.hasPin, false);
    hourly = (await call(owner, 'POST', '/portal/employees', { name: 'Tú', position: 'Phục vụ', payType: 'hourly', rate: 25_000 })).body.id;
    assert.equal((await call(owner, 'POST', `/portal/employees/${monthly}/pin`, { pin: '12a4' })).status, 400);
    assert.equal((await call(owner, 'POST', `/portal/employees/${monthly}/pin`, { pin: '2468' })).status, 200);
    // Chủ shop khác (chưa có gói) không đọc / sửa được nhân viên shop này
    assert.ok([403, 404].includes((await call(otherOwner, 'PATCH', `/portal/employees/${monthly}`, { name: 'Hack' })).status));
    assert.equal((await call(owner, 'GET', '/portal/employees')).body.find((e: any) => e.id === monthly).name, 'Lan');
  });

  test('máy bán hàng: chấm công bằng PIN — sai PIN 401, đúng thì vào ca rồi ra ca', async () => {
    const list = (await pos('GET', '/pos/attendance/employees')).body as any[];
    assert.deepEqual(list.map((e) => [e.name, e.hasPin, e.openSince]), [['Lan', true, null], ['Tú', false, null]]);
    assert.equal((await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '0000' })).status, 401);
    assert.equal((await pos('POST', '/pos/attendance/punch', { employeeId: hourly, pin: '1234' })).status, 409); // chưa có PIN
    const inn = await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468', deviceName: 'Quầy 1' });
    assert.equal(inn.body.action, 'in', JSON.stringify(inn.body));
    assert.ok((await pos('GET', '/pos/attendance/employees')).body.find((e: any) => e.id === monthly).openSince);
    const out = await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' });
    assert.equal(out.body.action, 'out');
    // Sai PIN 5 lần → khoá
    for (let i = 0; i < 5; i++) await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '1111' });
    assert.equal((await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' })).status, 429);
    // Đặt lại PIN → mở khoá
    await call(owner, 'POST', `/portal/employees/${monthly}/pin`, { pin: '2468' });
    assert.equal((await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' })).body.action, 'in');
    assert.equal((await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' })).body.action, 'out');
  });

  test('bảng lương: công theo ngày (≥4 giờ = 1 công, ít hơn = 0,5), thưởng / ứng; chốt lương khoá sửa công', async () => {
    const shift = (employeeId: string, day: string, from: string, to: string) =>
      call(owner, 'POST', '/portal/attendance', { employeeId, checkIn: `${M}-${day}T${from}:00+07:00`, checkOut: `${M}-${day}T${to}:00+07:00` });
    for (const d of ['01', '02', '03']) assert.equal((await shift(monthly, d, '08:00', '16:00')).status, 201);
    await shift(monthly, '04', '08:00', '11:00'); // 3 giờ → nửa công
    await shift(hourly, '01', '17:00', '21:30');
    await shift(hourly, '02', '17:00', '21:30');
    assert.equal((await shift(monthly, '05', '10:00', '09:00')).status, 400); // ra trước vào
    const bonus = await call(owner, 'POST', '/portal/payroll/adjustments', { employeeId: monthly, month: M, kind: 'bonus', amount: 200_000, note: 'Thưởng doanh số' });
    assert.equal(bonus.status, 201);
    await call(owner, 'POST', '/portal/payroll/adjustments', { employeeId: monthly, month: M, kind: 'advance', amount: 1_000_000 });

    const pr = (await call(owner, 'GET', `/portal/payroll?month=${M}`)).body;
    const a = pr.rows.find((r: any) => r.employeeId === monthly);
    const b = pr.rows.find((r: any) => r.employeeId === hourly);
    assert.deepEqual([a.pay.daysWorked, a.pay.workUnits, a.pay.basePay, a.pay.allowance, a.pay.total], [4, 3.5, 875_000, 500_000, 575_000]);
    assert.deepEqual([b.pay.hours, b.pay.basePay, b.pay.total], [9, 225_000, 225_000]);
    assert.equal(pr.total, 800_000);

    const closed = await call(owner, 'POST', '/portal/payroll/close', { month: M });
    assert.equal(closed.body.closed, 2, JSON.stringify(closed.body));
    // Đã chốt: không thêm công / thưởng của tháng đó; số trên phiếu giữ nguyên dù đổi mức lương
    assert.equal((await shift(monthly, '06', '08:00', '16:00')).status, 409);
    assert.equal((await call(owner, 'POST', '/portal/payroll/adjustments', { employeeId: monthly, month: M, kind: 'bonus', amount: 1 })).status, 409);
    await call(owner, 'PATCH', `/portal/employees/${monthly}`, { baseSalary: 9_000_000 });
    const after = (await call(owner, 'GET', `/portal/payroll?month=${M}`)).body.rows.find((r: any) => r.employeeId === monthly);
    assert.equal(after.pay.total, 575_000);
    assert.equal(after.payslip.status, 'closed');

    // Đã trả → không mở lại được; bỏ trả → mở lại → tính lại theo mức lương mới
    assert.equal((await call(owner, 'POST', `/portal/payslips/${after.payslip.id}/paid`, { paid: true })).status, 200);
    assert.equal((await call(owner, 'POST', '/portal/payroll/reopen', { month: M, employeeId: monthly })).status, 409);
    await call(owner, 'POST', `/portal/payslips/${after.payslip.id}/paid`, { paid: false });
    assert.equal((await call(owner, 'POST', '/portal/payroll/reopen', { month: M, employeeId: monthly })).status, 200);
    const re = (await call(owner, 'GET', `/portal/payroll?month=${M}`)).body.rows.find((r: any) => r.employeeId === monthly);
    assert.equal(re.payslip, null);
    assert.equal(re.pay.basePay, Math.round((9_000_000 * 3.5) / 26));
  });

  test('giờ làm của shop: ca thường chỉ tính trong khung giờ, tăng ca (OT) tính đủ và trả theo %', async () => {
    const M2 = '2026-08';
    assert.deepEqual((await call(owner, 'GET', '/portal/payroll/settings')).body, { hours: null, workDays: [0, 1, 2, 3, 4, 5, 6], lateGraceMinutes: 5, otPercent: 100 });
    assert.equal((await call(owner, 'PUT', '/portal/payroll/settings', { hours: { start: '08:00', end: '08:00' } })).status, 400);
    assert.equal((await call(owner, 'PUT', '/portal/payroll/settings', { hours: { start: '8h', end: '17:00' } })).status, 400);
    const set = await call(owner, 'PUT', '/portal/payroll/settings', { hours: { start: '08:00', end: '17:00' }, otPercent: 150 });
    assert.deepEqual([set.body.hours, set.body.otPercent], [{ start: '08:00', end: '17:00' }, 150]);

    const shift = (employeeId: string, day: string, from: string, to: string | null, kind?: string) =>
      call(owner, 'POST', '/portal/attendance', {
        employeeId, kind, checkIn: `${M2}-${day}T${from}:00+07:00`, checkOut: to && `${M2}-${day}T${to}:00+07:00`,
      });
    // Đến sớm 30 phút, về muộn 45 phút → chỉ tính 08:00–17:00
    const early = await shift(monthly, '03', '07:30', '17:45');
    assert.deepEqual([early.body.minutes, early.body.actualMinutes, early.body.kind], [540, 615, 'regular']);
    assert.equal((await shift(monthly, '04', '08:30', '12:00')).body.minutes, 210); // nửa công
    assert.equal((await shift(monthly, '04', '18:00', null, 'overtime')).status, 400); // tăng ca phải có giờ kết thúc
    const ot = await shift(monthly, '04', '18:00', '21:00', 'overtime');
    assert.deepEqual([ot.status, ot.body.minutes], [201, 180]);
    await shift(hourly, '05', '20:00', '22:00', 'overtime');

    const pr = (await call(owner, 'GET', `/portal/payroll?month=${M2}`)).body;
    const a = pr.rows.find((r: any) => r.employeeId === monthly).pay;
    // 1,5 công × 9tr / 26; OT 3 giờ = (9tr / 26 / 9 giờ) × 3 × 150%
    assert.deepEqual([a.daysWorked, a.workUnits, a.otHours, a.basePay, a.otPay, a.total], [2, 1.5, 3, 519_231, 173_077, 1_192_308]);
    const b = pr.rows.find((r: any) => r.employeeId === hourly).pay;
    assert.deepEqual([b.hours, b.otHours, b.basePay, b.otPay, b.total], [0, 2, 0, 75_000, 75_000]);

    // Bỏ giờ làm → ca thường tính đủ thời gian
    await call(owner, 'PUT', '/portal/payroll/settings', { hours: null, otPercent: 150 });
    const all = (await call(owner, 'GET', `/portal/attendance?month=${M2}`)).body.find((s: any) => s.id === early.body.id);
    assert.equal(all.minutes, 615);

    // Ngày làm T3–T7: ca thường ngày 03/08 (Thứ 2) tự thành tăng ca
    await call(owner, 'PUT', '/portal/payroll/settings', { hours: { start: '08:00', end: '17:00' }, workDays: [6, 2, 3, 4, 5, 5], otPercent: 150 });
    assert.deepEqual((await call(owner, 'GET', '/portal/payroll/settings')).body.workDays, [2, 3, 4, 5, 6]);
    assert.equal((await call(owner, 'PUT', '/portal/payroll/settings', { hours: null, workDays: [] })).status, 400);
    const off = (await call(owner, 'GET', `/portal/attendance?month=${M2}`)).body.find((s: any) => s.id === early.body.id);
    assert.deepEqual([off.kind, off.countedAs, off.offDay, off.minutes], ['regular', 'overtime', true, 615]);
  });

  test('đi trễ: quá số phút cho phép → bắt buộc lý do, chủ shop duyệt thì tính từ giờ bắt đầu; nhân viên xem kết quả bằng PIN', async () => {
    // Giờ bắt đầu = 30 phút trước, theo giờ Việt Nam
    const vn = (ms: number) => new Date(Date.now() + 7 * 3_600_000 + ms).toISOString().slice(11, 16);
    await call(owner, 'PUT', '/portal/payroll/settings', { hours: { start: vn(-30 * 60_000), end: vn(6 * 3_600_000) }, lateGraceMinutes: 5 });
    const list = (await pos('GET', '/pos/attendance/employees')).body as any[];
    assert.ok(list.find((e) => e.id === monthly).lateMinutes >= 29);
    const noReason = await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' });
    assert.equal(noReason.status, 400);
    assert.match(noReason.body.error, /lý do/);
    const inn = (await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468', lateReason: 'Kẹt xe' })).body;
    assert.deepEqual([inn.action, inn.lateStatus], ['in', 'pending']);
    await pos('POST', '/pos/attendance/punch', { employeeId: monthly, pin: '2468' }); // ra ca ngay

    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    const find = async () => (await call(owner, 'GET', `/portal/attendance?month=${month}`)).body.find((s: any) => s.lateReason === 'Kẹt xe');
    const late = await find();
    assert.ok(late.minutes <= 1); // chờ duyệt → tính từ giờ vào thực tế
    assert.equal((await call(owner, 'POST', `/portal/attendance/${late.id}/late`, { approve: true })).status, 200);
    assert.ok((await find()).minutes >= 29); // duyệt → tính từ giờ bắt đầu

    // Nhân viên xem công: sai PIN 401, đúng PIN thấy trạng thái duyệt
    assert.equal((await pos('POST', '/pos/attendance/mine', { employeeId: monthly, pin: '0000' })).status, 401);
    const mine = (await pos('POST', '/pos/attendance/mine', { employeeId: monthly, pin: '2468' })).body;
    assert.equal(mine.shifts.find((s: any) => s.id === late.id).lateStatus, 'approved');

    await call(owner, 'POST', `/portal/attendance/${late.id}/late`, { approve: false });
    assert.ok((await find()).minutes <= 1);
    // Ca không trễ → không duyệt được
    const ok = (await pos('POST', '/pos/attendance/mine', { employeeId: monthly, pin: '2468' })).body.shifts.find((s: any) => !s.lateStatus);
    if (ok) assert.equal((await call(owner, 'POST', `/portal/attendance/${ok.id}/late`, { approve: true })).status, 409);
    await call(owner, 'PUT', '/portal/payroll/settings', { hours: null });
  });

  test('vượt số nhân viên của gói → 409 (cả nhân viên lẫn tài khoản thu ngân)', async () => {
    for (let i = 0; i < 8; i++) assert.equal((await call(owner, 'POST', '/portal/employees', { name: `NV ${i}` })).status, 201);
    const over = await call(owner, 'POST', '/portal/employees', { name: 'NV thừa' });
    assert.equal(over.status, 409);
    assert.match(over.body.error, /tối đa 10 nhân viên/);
    // Nhân viên nghỉ việc không tính
    assert.equal((await call(owner, 'POST', '/portal/employees', { name: 'NV đã nghỉ', isActive: false })).status, 201);
  });
});

describe('Khách đăng ký từ trang giới thiệu (leads)', () => {
  const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const send = (body: unknown, clientIp = ip) =>
    fetch(base + '/public/leads', { method: 'POST', headers: { 'content-type': 'application/json', 'x-client-ip': clientIp }, body: JSON.stringify(body) }).then(
      async (r) => ({ status: r.status, body: (await r.json()) as any }),
    );
  const phone = `09${String(Date.now()).slice(-8)}`;
  let id = '';

  after(async () => {
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("DELETE FROM leads WHERE name LIKE 'ZZT%'");
    } finally {
      await db.end();
    }
  });

  test('gửi form → 1 dòng mới; SĐT chuẩn hoá; SĐT sai → 400; ô bẫy bot thì bỏ qua', async () => {
    const r = await send({ name: 'ZZT Chị Hạnh', phone: `+84 ${phone.slice(1, 4)} ${phone.slice(4)}`, shopName: 'Trà sữa Hạnh', address: 'Q.7, TP.HCM', shopType: 'cafe', need: 'quote', source: '/thiet-bi' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await send({ name: 'ZZT Sai', phone: '12345' })).status, 400);
    assert.equal((await send({ name: 'ZZT Bot', phone, website: 'http://spam' })).status, 201);
    const list = (await api('GET', `/admin/leads?search=${phone}`)).body;
    assert.deepEqual(list.rows.map((l: any) => [l.name, l.phone, l.status, l.need, l.shopType]), [['ZZT Chị Hạnh', phone, 'new', 'quote', 'cafe']]);
    id = list.rows[0].id;
    assert.ok(list.counts.new >= 1);
    assert.equal((await fetch(base + '/admin/leads')).status, 401);
  });

  test('Admin đổi trạng thái + ghi chú → lịch sử; gửi lại cùng SĐT là dòng mới', async () => {
    assert.equal((await api('PATCH', `/admin/leads/${id}`, { status: 'contacted', note: 'Đã gọi, hẹn qua quán' })).status, 200);
    assert.equal((await api('PATCH', `/admin/leads/${id}`, { status: 'waiting', adminNote: 'Quán 2 tầng' })).status, 200);
    assert.equal((await api('PATCH', `/admin/leads/${id}`, { status: 'bogus' })).status, 400);
    await send({ name: 'ZZT Chị Hạnh', phone, need: 'trial' });
    const d = (await api('GET', `/admin/leads/${id}`)).body;
    assert.equal(d.status, 'waiting');
    assert.equal(d.adminNote, 'Quán 2 tầng');
    assert.deepEqual(d.events.map((e: any) => [e.fromStatus, e.toStatus, e.note]), [['contacted', 'waiting', null], ['new', 'contacted', 'Đã gọi, hẹn qua quán']]);
    assert.equal(d.others.length, 1);
    assert.equal(d.otherCount, 1);
  });

  test('gửi quá 5 lần / 10 phút cùng IP → 429; IP giả từ ngoài không né được (chỉ tin x-client-ip từ mạng nội bộ)', async () => {
    const ip2 = `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    for (let i = 0; i < 5; i++) assert.equal((await send({ name: `ZZT Spam ${i}`, phone }, ip2)).status, 201);
    assert.equal((await send({ name: 'ZZT Spam 6', phone }, ip2)).status, 429);
  });
});

describe('Hồ sơ nhà cung cấp & báo cáo sự cố', () => {
  let tenantId = '';
  let owner = '';
  let dev: { license: string; device: string };
  let before0: any;
  const call = (token: string, method: string, path: string, body?: unknown, device?: string) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(device ? { 'x-device-id': device } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  before(async () => {
    before0 = (await api('GET', '/admin/provider-profile')).body;
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTSC', name: 'Shop Sự Cố', phone: '0911000111' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const device = randomUUID();
    dev = { license: (await api('POST', '/pos/activate', { code, deviceId: device }, false)).body.token, device };
    const email = `zzt-sc-${Date.now()}@example.com`;
    const o = await api('POST', `/admin/tenants/${tenantId}/owners`, { email, name: 'Chủ SC' });
    owner = (await call('', 'POST', '/portal/auth/login', { email, password: o.body.password })).body.token;
  });

  after(async () => {
    // Trả hồ sơ nhà cung cấp về như trước khi chạy test
    const { name, phone, zalo, email, address, website, facebook, hours } = before0;
    await api('PUT', '/admin/provider-profile', { name, phone, zalo, email, address, website, facebook, hours });
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("DELETE FROM incidents WHERE tenant_id IN (SELECT id FROM tenants WHERE code LIKE 'ZZT%')");
    } finally {
      await db.end();
    }
  });

  test('Admin sửa hồ sơ → /public/support đổi ngay (Zalo số → link); email sai → 400', async () => {
    const r = await api('PUT', '/admin/provider-profile', { name: 'Mở Hàng', phone: '0909 123 456', zalo: '0909123456', email: 'hotro@mohang.vn', address: 'Q.1, TP.HCM', hours: '8:00 – 22:00' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pub = (await fetch(base + '/public/support').then((x) => x.json())) as any;
    // Hotline được chuẩn hoá (bỏ dấu cách) giống mọi SĐT khác
    assert.deepEqual([pub.phone, pub.zalo, pub.email, pub.hours], ['0909123456', 'https://zalo.me/84909123456', 'hotro@mohang.vn', '8:00 – 22:00']);
    assert.equal((await api('PUT', '/admin/provider-profile', { email: 'khong-phai-email' })).status, 400);
  });

  test('chủ shop gửi sự cố ở cổng; app gửi kèm thông tin kỹ thuật; shop chỉ thấy sự cố của mình', async () => {
    const a = await call(owner, 'POST', '/portal/incidents', { category: 'printer', severity: 'urgent', description: 'Máy in bill không in được từ sáng', contactPhone: '0911000111' });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.match(a.body.code, /^SC\d{6}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(a.body.support.phone, '0909123456');
    const b = await call(dev.license, 'POST', '/pos/incidents', { category: 'sync', description: 'Đồng bộ báo lỗi liên tục', context: { appVersion: '0.1.0', lastError: 'ECONNRESET' } }, dev.device);
    assert.equal(b.status, 201, JSON.stringify(b.body));
    assert.equal((await call(owner, 'POST', '/portal/incidents', { category: 'printer', description: 'ab' })).status, 400);
    const mine = (await call(owner, 'GET', '/portal/incidents')).body.rows as any[];
    assert.deepEqual(mine.map((i) => i.category).sort(), ['printer', 'sync']);
  });

  test('Admin: danh sách (khẩn cấp lên đầu), đổi trạng thái + ghi chú; chủ shop chỉ thấy ghi chú công khai', async () => {
    const list = (await api('GET', `/admin/incidents?tenantId=${tenantId}`)).body;
    assert.equal(list.rows[0].severity, 'urgent');
    assert.equal(list.rows[1].context.lastError, 'ECONNRESET');
    assert.equal(list.rows[1].contactPhone, '0911000111'); // không ghi SĐT → lấy SĐT của shop
    const id = list.rows[0].id;
    assert.equal((await api('PATCH', `/admin/incidents/${id}`, { status: 'in_progress', note: 'Kỹ thuật đang gọi cho shop', public: true })).status, 200);
    assert.equal((await api('PATCH', `/admin/incidents/${id}`, { note: 'Nghi dây USB lỏng', public: false })).status, 200);
    assert.equal((await api('PATCH', `/admin/incidents/${id}`, { status: 'resolved', note: 'Đã thay dây USB, in bình thường', public: true })).status, 200);
    const d = (await api('GET', `/admin/incidents/${id}`)).body;
    assert.equal(d.status, 'resolved');
    assert.ok(d.resolvedAt);
    assert.equal(d.events.length, 3);
    const mine = (await call(owner, 'GET', '/portal/incidents')).body.rows.find((i: any) => i.id === id);
    assert.equal(mine.status, 'resolved');
    assert.deepEqual(mine.replies.map((r: any) => r.note), ['Đã thay dây USB, in bình thường', 'Kỹ thuật đang gọi cho shop']);
  });

  test('một shop gửi quá 10 sự cố / giờ → 429', async () => {
    for (let i = 0; i < 8; i++) await call(owner, 'POST', '/portal/incidents', { category: 'other', description: `Thử gửi nhiều lần ${i}` });
    assert.equal((await call(owner, 'POST', '/portal/incidents', { category: 'other', description: 'Lần thứ 11' })).status, 429);
  });
});

describe('Gọi món QR tại bàn (bước I1+)', () => {
  let tenantId = '';
  const devs: { license: string; device: string }[] = [];
  let other: { license: string; device: string };
  let token = '';

  const activateOn = async (tid: string) => {
    const act = (await api('POST', `/admin/tenants/${tid}/activation-codes`)).body.code;
    const device = randomUUID();
    const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
    return { license, device };
  };
  const call = (d: { license: string; device: string }, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.license}`, 'x-device-id': d.device },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const pub = (method: string, path: string, body?: unknown) => api(method, `/public/order/${path}`, body, false);
  const row = (d: { device: string }, id: string, extra: Record<string, unknown>) => {
    const at = new Date().toISOString();
    return { id, created_at: at, updated_at: at, deleted_at: null, version: 1, device_id: d.device, ...extra };
  };
  const setPlan = async (tid: string, code: string) => {
    const db = superuserClient();
    await db.connect();
    try {
      await db.query("UPDATE subscriptions SET plan_id = (SELECT id FROM plans WHERE code = $2) WHERE tenant_id = $1 AND status <> 'cancelled'", [tid, code]);
    } finally {
      await db.end();
    }
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTQR', name: 'Quán Cà Phê QR' })).body.id;
    const otherId = (await api('POST', '/admin/tenants', { code: 'ZZTQR2', name: 'Quán Khác' })).body.id;
    devs.push(await activateOn(tenantId), await activateOn(tenantId));
    other = await activateOn(otherId);
    const [a] = devs as [typeof other];
    await call(a, 'POST', '/sync/push', {
      entity: 'categories',
      rows: [row(a, 'cat-drink', { name: 'Đồ uống', parent_id: null, sort_order: 1 })],
    });
    await call(a, 'POST', '/sync/push', {
      entity: 'products',
      rows: [
        row(a, 'p-cf', { sku: 'CF', name: 'Cà phê sữa', sale_price: 25000, unit: 'ly', category_id: 'cat-drink', tracking_mode: 'quantity', is_active: 1 }),
        row(a, 'p-off', { sku: 'OFF', name: 'Món ngừng bán', sale_price: 10000, tracking_mode: 'quantity', is_active: 0 }),
        row(a, 'p-sn', { sku: 'SN', name: 'Điện thoại', sale_price: 9, tracking_mode: 'serial', is_active: 1 }),
      ],
    });
  });

  test('gói không có qrOrder → không tạo được mã QR bàn', async () => {
    const r = await call(devs[0]!, 'POST', '/pos/qr-tables', { tableId: 'tb1', tableName: 'Bàn 1' });
    assert.equal(r.status, 403);
  });

  test('gói F&B: tạo mã QR, gọi lại giữ nguyên mã (đổi tên bàn), regenerate đổi mã cũ hết dùng', async () => {
    await setPlan(tenantId, 'fnb_basic');
    const r1 = await call(devs[0]!, 'POST', '/pos/qr-tables', { tableId: 'tb1', tableName: 'Bàn 1' });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.match(r1.body.token, /^[A-Za-z0-9_-]{22}$/);
    const r2 = await call(devs[1]!, 'POST', '/pos/qr-tables', { tableId: 'tb1', tableName: 'Bàn 01' });
    assert.equal(r2.body.token, r1.body.token);
    const r3 = await call(devs[0]!, 'POST', '/pos/qr-tables', { tableId: 'tb1', tableName: 'Bàn 01', regenerate: true });
    assert.notEqual(r3.body.token, r1.body.token);
    assert.equal((await pub('GET', r1.body.token)).status, 404);
    token = r3.body.token;
  });

  test('thực đơn công khai: chỉ món đang bán, không hàng serial, có danh mục', async () => {
    const m = await pub('GET', token);
    assert.equal(m.status, 200);
    assert.equal(m.body.shop.name, 'Quán Cà Phê QR');
    assert.equal(m.body.table.name, 'Bàn 01');
    assert.equal(m.body.open, true);
    assert.deepEqual(
      m.body.items.map((i: any) => [i.id, i.price]),
      [['p-cf', 25000]],
    );
    assert.deepEqual(m.body.categories, [{ id: 'cat-drink', name: 'Đồ uống' }]);
    assert.equal((await pub('GET', 'ma-sai')).status, 404);
  });

  test('gửi gọi món: giá tính ở máy chủ, món ngừng bán bị từ chối, máy POS thấy yêu cầu', async () => {
    assert.equal((await pub('POST', token, { items: [{ productId: 'p-off', qty: 1 }] })).status, 409);
    assert.equal((await pub('POST', token, { items: [] })).status, 400);
    const r = await pub('POST', token, { items: [{ productId: 'p-cf', qty: 2, note: 'Ít đá', unitPrice: 1 }], note: 'Bàn ngoài hiên' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.total, 50000);
    const list = await call(devs[1]!, 'GET', '/pos/qr-requests');
    assert.equal(list.body.allowed, true);
    assert.equal(list.body.requests.length, 1);
    assert.deepEqual(list.body.requests[0].items, [{ productId: 'p-cf', name: 'Cà phê sữa', qty: 2, unitPrice: 25000, note: 'Ít đá' }]);
    assert.equal(list.body.requests[0].tableId, 'tb1');
    // Shop khác không thấy
    assert.equal((await call(other, 'GET', '/pos/qr-requests')).body.requests.length, 0);
  });

  test('chỉ một máy nhận được; máy shop khác không xử lý được', async () => {
    const pending = (await call(devs[0]!, 'GET', '/pos/qr-requests')).body.requests[0];
    const [ra, rb] = await Promise.all([
      call(devs[0]!, 'POST', `/pos/qr-requests/${pending.id}/accept`),
      call(devs[1]!, 'POST', `/pos/qr-requests/${pending.id}/accept`),
    ]);
    assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
    assert.equal((await call(devs[0]!, 'GET', '/pos/qr-requests')).body.requests.length, 0);
    assert.equal((await call(other, 'POST', `/pos/qr-requests/${pending.id}/reject`, {})).status, 409);
  });

  test('khách xem trạng thái; từ chối kèm lý do; giới hạn 5 yêu cầu chờ mỗi bàn', async () => {
    const sent = await pub('POST', token, { items: [{ productId: 'p-cf', qty: 1 }] });
    assert.equal((await pub('GET', `${token}/requests/${sent.body.id}`)).body.status, 'new');
    const id = (await call(devs[0]!, 'GET', '/pos/qr-requests')).body.requests[0].id;
    await call(devs[0]!, 'POST', `/pos/qr-requests/${id}/reject`, { reason: 'Hết món' });
    const st = await pub('GET', `${token}/requests/${sent.body.id}`);
    assert.deepEqual([st.body.status, st.body.reason], ['rejected', 'Hết món']);
    for (let i = 0; i < 5; i++) assert.equal((await pub('POST', token, { items: [{ productId: 'p-cf', qty: 1 }] })).status, 201);
    assert.equal((await pub('POST', token, { items: [{ productId: 'p-cf', qty: 1 }] })).status, 429);
  });

  test('gói không còn qrOrder → trang gọi món đóng, không gửi được', async () => {
    await setPlan(tenantId, 'retail_basic');
    const m = await pub('GET', token);
    assert.equal(m.body.open, false);
    assert.equal(m.body.items.length, 0);
    assert.equal((await pub('POST', token, { items: [{ productId: 'p-cf', qty: 1 }] })).status, 403);
  });
});

describe('Đăng nhập Zalo (bước Z1)', () => {
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.end();
    }
  };
  const call = (t: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  /** Zalo giả: code-X → access token tok-X → id Zalo "zzt-zalo-X". */
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  let savedSettings: unknown[] = [];
  let tenantId = '';
  let ownerToken = '';
  let cashier = { email: '', password: '' };
  const returnTo = 'http://localhost:3000/portal/account';

  /** Bắt đầu → giả lập Zalo gọi về → trả Location sau callback. */
  async function flow(app: string, code: string, opts: { bearer?: string; device?: unknown; extra?: Record<string, string> } = {}) {
    const s = await call(opts.bearer ?? '', 'POST', '/auth/zalo/start', { app, returnTo, device: opts.device }, opts.extra);
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const url = new URL(s.body.url);
    const res = await fetch(`${base}/auth/zalo/callback?code=${code}&state=${url.searchParams.get('state')}`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    return { start: url, location: new URL(res.headers.get('location')!) };
  }

  before(async () => {
    savedSettings = await su("SELECT value FROM system_settings WHERE key = 'zalo_login'");
    await su("DELETE FROM system_settings WHERE key = 'zalo_login'");
    setZaloHttp(async (url, init) => {
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
      calls.push({ url: String(url), headers, body: String(init?.body ?? '') });
      if (String(url).includes('access_token')) {
        const code = new URLSearchParams(String(init?.body)).get('code')!;
        if (code === 'bad') return new Response(JSON.stringify({ error: -14014, error_description: 'Invalid code' }));
        return new Response(JSON.stringify({ access_token: `tok-${code}`, expires_in: '3600' }));
      }
      const tok = headers['access_token']!;
      return new Response(JSON.stringify({ id: `zzt-zalo-${tok.slice(4)}`, name: `Zalo ${tok.slice(4)}`, picture: { data: { url: 'https://img/x.jpg' } } }));
    });
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTZALO', name: 'Shop Zalo' })).body.id;
    const email = `zzt-zalo-owner-${Date.now()}@example.com`;
    const o = await api('POST', `/admin/tenants/${tenantId}/owners`, { email, name: 'Chủ Zalo' });
    ownerToken = (await call('', 'POST', '/portal/auth/login', { email, password: o.body.password })).body.token;
    const c = await call(ownerToken, 'POST', '/portal/staff', { email: `zzt-zalo-cashier-${Date.now()}@example.com`, name: 'Thu ngân Zalo' });
    cashier = { email: c.body.email, password: c.body.password };
  });

  after(async () => {
    setZaloHttp(null);
    await su("DELETE FROM oauth_identities WHERE provider_user_id LIKE 'zzt-zalo-%'");
    await su("DELETE FROM system_settings WHERE key = 'zalo_login'");
    for (const r of savedSettings as { value: unknown }[]) {
      await su("INSERT INTO system_settings (key, value) VALUES ('zalo_login', $1)", [JSON.stringify(r.value)]);
    }
  });

  test('Admin cấu hình theo từng ứng dụng; secret mã hoá, không trả ra ngoài', async () => {
    assert.deepEqual((await call('', 'GET', '/auth/zalo/apps')).body, { admin: false, portal: false, pos: false, tech: false });
    assert.equal((await api('PUT', '/admin/integrations/zalo/portal', { enabled: true, appId: '111' })).status, 400);
    assert.equal((await api('PUT', '/admin/integrations/zalo/portal', { enabled: true, appId: 'abc', secret: 's' })).status, 400);
    const put = await api('PUT', '/admin/integrations/zalo/portal', { enabled: true, appId: '111', secret: 'portal-secret' });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.hasSecret, true);
    await api('PUT', '/admin/integrations/zalo/pos', { enabled: true, appId: '222', secret: 'pos-secret' });
    await api('PUT', '/admin/integrations/zalo/admin', { enabled: true, appId: '333', secret: 'admin-secret' });
    // Đổi App ID, bỏ trống secret = giữ secret cũ
    assert.equal((await api('PUT', '/admin/integrations/zalo/admin', { enabled: true, appId: '334' })).body.hasSecret, true);
    const cfg = (await api('GET', '/admin/integrations/zalo')).body;
    assert.match(cfg.callbackUrl, /\/auth\/zalo\/callback$/);
    assert.equal(JSON.stringify(cfg).includes('secret"'), false);
    assert.deepEqual(
      cfg.apps.map((a: any) => [a.app, a.enabled, a.appId, a.hasSecret]),
      [['admin', true, '334', true], ['portal', true, '111', true], ['pos', true, '222', true], ['tech', false, '', false]],
    );
    const raw = JSON.stringify((await su("SELECT value FROM system_settings WHERE key = 'zalo_login'"))[0]);
    assert.equal(raw.includes('portal-secret'), false);
    assert.deepEqual((await call('', 'GET', '/auth/zalo/apps')).body, { admin: true, portal: true, pos: true, tech: false });
    // Chủ shop không cấu hình được
    assert.equal((await call(ownerToken, 'GET', '/admin/integrations/zalo')).status, 401);
  });

  test('Chặn: ứng dụng chưa bật, địa chỉ quay về lạ', async () => {
    assert.equal((await call('', 'POST', '/auth/zalo/start', { app: 'tech', returnTo })).status, 400);
    assert.equal((await call('', 'POST', '/auth/zalo/start', { app: 'portal', returnTo: 'https://evil.example/steal' })).status, 400);
    assert.equal((await call('', 'POST', '/auth/zalo/start', { app: 'pos', returnTo })).status, 400); // thiếu thông tin máy
    // Bản APK (Capacitor) quay về https://localhost — chỉ app bán hàng được phép
    const apk = { returnTo: 'https://localhost/app/', device: { deviceId: randomUUID() } };
    assert.equal((await call('', 'POST', '/auth/zalo/start', { app: 'pos', ...apk })).status, 200);
    assert.equal((await call('', 'POST', '/auth/zalo/start', { app: 'portal', returnTo: apk.returnTo })).status, 400);
  });

  test('Chủ shop liên kết Zalo (PKCE) rồi đăng nhập Cổng chủ shop bằng Zalo', async () => {
    calls.length = 0;
    const { start, location } = await flow('portal', 'A', { bearer: ownerToken });
    assert.equal(start.origin + start.pathname, 'https://oauth.zaloapp.com/v4/permission');
    assert.equal(start.searchParams.get('app_id'), '111');
    assert.equal(location.searchParams.get('zalo_linked'), '1');
    // PKCE: verifier gửi lên Zalo khớp code_challenge; secret đi trong header
    const tokenCall = calls.find((c) => c.url.includes('access_token'))!;
    const verifier = new URLSearchParams(tokenCall.body).get('code_verifier')!;
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), start.searchParams.get('code_challenge'));
    assert.equal(tokenCall.headers['secret_key'], 'portal-secret');
    const link = await call(ownerToken, 'GET', '/auth/zalo/link?app=portal');
    assert.deepEqual([link.body.linked, link.body.name], [true, 'Zalo A']);

    const login = await flow('portal', 'A');
    const ticket = login.location.searchParams.get('zalo_ticket')!;
    assert.ok(ticket);
    assert.equal(login.location.pathname, '/portal/account');
    const r = await call('', 'POST', '/auth/zalo/redeem', { ticket });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call(r.body.token, 'GET', '/portal/me')).status, 200);
    // Ticket dùng một lần
    assert.equal((await call('', 'POST', '/auth/zalo/redeem', { ticket })).status, 400);
  });

  test('Zalo chưa liên kết / Zalo từ chối / state lạ → báo lỗi, không cấp ticket', async () => {
    const a = await flow('portal', 'B');
    assert.equal(a.location.searchParams.get('zalo_ticket'), null);
    assert.match(a.location.searchParams.get('zalo_error')!, /chưa liên kết/);
    const b = await flow('portal', 'bad');
    assert.match(b.location.searchParams.get('zalo_error')!, /từ chối/);
    assert.equal((await fetch(`${base}/auth/zalo/callback?code=A&state=khong-co`, { redirect: 'manual' })).status, 400);
    // Một Zalo không liên kết được cho hai người
    const admin = await flow('portal', 'A', { bearer: ownerToken });
    assert.equal(admin.location.searchParams.get('zalo_linked'), '1'); // liên kết lại chính mình: được
  });

  test('Thu ngân: liên kết trong app bán hàng rồi đăng nhập máy mới bằng Zalo (tự kích hoạt máy)', async () => {
    const dev1 = randomUUID();
    const pw = await call('', 'POST', '/pos/login', { email: cashier.email, password: cashier.password, deviceId: dev1 });
    assert.equal(pw.status, 200, JSON.stringify(pw.body));
    const linked = await flow('pos', 'C', { bearer: pw.body.token, extra: { 'x-device-id': dev1 } });
    assert.equal(linked.location.searchParams.get('zalo_linked'), '1');
    // Thu ngân không vào được Cổng chủ shop bằng Zalo của app bán hàng (khác ứng dụng → chưa liên kết)
    assert.match((await flow('portal', 'C')).location.searchParams.get('zalo_error')!, /chưa liên kết/);

    const dev2 = randomUUID();
    const login = await flow('pos', 'C', { device: { deviceId: dev2, machineName: 'Điện thoại thử' } });
    const r = await call('', 'POST', '/auth/zalo/redeem', { ticket: login.location.searchParams.get('zalo_ticket') });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.claims.deviceId, dev2);
    assert.equal(r.body.user.role, 'cashier');
    const audit = await su("SELECT data FROM audit_logs WHERE action = 'pos.login' AND data->>'deviceId' = $1", [dev2]);
    assert.equal(audit[0]?.data.via, 'zalo');
  });

  test('Admin liên kết / gỡ liên kết Zalo', async () => {
    const l = await flow('admin', 'D', { bearer: token });
    assert.equal(l.location.searchParams.get('zalo_linked'), '1');
    const r = await call('', 'POST', '/auth/zalo/redeem', { ticket: (await flow('admin', 'D')).location.searchParams.get('zalo_ticket') });
    assert.equal(r.body.user.role, 'super_admin');
    assert.equal((await call(r.body.token, 'GET', '/admin/auth/me')).status, 200);
    assert.equal((await call(token, 'DELETE', '/auth/zalo/link?app=admin')).status, 200);
    assert.equal((await call(token, 'GET', '/auth/zalo/link?app=admin')).body.linked, false);
    assert.match((await flow('admin', 'D')).location.searchParams.get('zalo_error')!, /chưa liên kết/);
  });
});

describe('Thông tin cửa hàng dùng chung giữa các máy (bước M3b)', () => {
  const devices: { id: string; token: string }[] = [];
  const req = (d: { id: string; token: string }, method: string, body?: unknown) =>
    fetch(base + '/sync/shop-settings', {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.token}`, 'x-device-id': d.id },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const data = (shopName: string) => ({
    shopName,
    phone: '0901234567',
    address: '1 Lê Lợi',
    bankBin: '970436',
    bankAccountNo: '0011001234567',
    bankAccountName: 'NGUYEN VAN A',
    receiptFooter: 'Cảm ơn!',
  });

  before(async () => {
    const tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTSHOP', name: 'Shop cài đặt chung' })).body.id;
    for (let i = 0; i < 2; i++) {
      const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
      const id = randomUUID();
      const token = (await api('POST', '/pos/activate', { code, deviceId: id }, false)).body.token;
      devices.push({ id, token });
    }
  });

  test('máy A lưu → máy B lấy được; bản cũ hơn không ghi đè', async () => {
    const [a, b] = devices as [{ id: string; token: string }, { id: string; token: string }];
    assert.deepEqual((await req(b, 'GET')).body, { data: null, updatedAt: null });
    const put = await req(a, 'PUT', { data: data('Shop A'), updatedAt: '2026-10-03T10:00:00.000Z' });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.accepted, true);
    const got = await req(b, 'GET');
    assert.equal(got.body.data.shopName, 'Shop A');
    assert.equal(got.body.updatedAt, '2026-10-03T10:00:00.000Z');
    // Máy B sửa trước đó (giờ cũ hơn) → bỏ qua
    assert.equal((await req(b, 'PUT', { data: data('Shop B cũ'), updatedAt: '2026-10-03T09:00:00.000Z' })).body.accepted, false);
    assert.equal((await req(b, 'PUT', { data: data('Shop B mới'), updatedAt: '2026-10-03T11:00:00.000Z' })).body.accepted, true);
    assert.equal((await req(a, 'GET')).body.data.shopName, 'Shop B mới');
    // Máy bản cũ không gửi wifi → mặc định trống; bản mới gửi wifi → máy kia nhận được
    assert.equal((await req(a, 'GET')).body.data.wifiName, '');
    assert.equal((await req(b, 'PUT', { data: { ...data('Shop B mới'), wifiName: 'ShopB', wifiPassword: 'Ab12345678' }, updatedAt: '2026-10-03T11:30:00.000Z' })).body.accepted, true);
    assert.equal((await req(a, 'GET')).body.data.wifiPassword, 'Ab12345678');
    assert.equal((await req(a, 'PUT', { data: { shopName: 'thiếu trường' }, updatedAt: '2026-10-03T12:00:00.000Z' })).status, 400);
  });

  test('máy gửi SĐT / số tài khoản dạng cũ → chuẩn hoá, không báo lỗi; số tài khoản giữ chữ cái (VietQR cho phép)', async () => {
    const [a] = devices as [{ id: string; token: string }];
    const put = await req(a, 'PUT', {
      data: { ...data('Shop chuẩn hoá'), phone: '0912 345 678', bankAccountNo: 'VQR 0011-ab99' },
      updatedAt: '2027-01-01T10:00:00.000Z',
    });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    const got = (await req(a, 'GET')).body.data;
    assert.deepEqual([got.phone, got.bankAccountNo], ['0912345678', 'VQR0011ab99']);
  });
});

describe('Chế độ mạng: bắt buộc lên mạng xác thực định kỳ', () => {
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.end();
    }
  };
  let tenantId = '';
  const device = randomUUID();
  let license = '';
  const refresh = async () => {
    const r = await fetch(base + '/pos/license/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${license}`, 'x-device-id': device },
      body: JSON.stringify({ deviceId: device }),
    }).then(async (res) => ({ status: res.status, body: (await res.json()) as any }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    license = r.body.token;
    return r.body.claims;
  };

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTOFF', name: 'Shop chợ' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    const r = await api('POST', '/pos/activate', { code, deviceId: device }, false);
    license = r.body.token;
  });

  test('mặc định 7 ngày; chế độ chợ khi đang dùng thử vẫn 7 ngày', async () => {
    assert.equal((await api('GET', `/admin/tenants/${tenantId}`)).body.offlineMode, 'normal');
    assert.equal((await refresh()).maxOfflineDays, 7);
    const p = await api('PATCH', `/admin/tenants/${tenantId}`, { offlineMode: 'market' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.offlineMode, 'market');
    assert.equal((await refresh()).maxOfflineDays, 7);
  });

  test('chế độ chợ + đã trả tiền → 30 ngày; về chế độ thường → 7 ngày', async () => {
    await su("UPDATE subscriptions SET status = 'active' WHERE tenant_id = $1 AND status = 'trial'", [tenantId]);
    assert.equal((await refresh()).maxOfflineDays, 30);
    await api('PATCH', `/admin/tenants/${tenantId}`, { offlineMode: 'normal' });
    assert.equal((await refresh()).maxOfflineDays, 7);
  });

  test('giá trị lạ → 400', async () => {
    assert.equal((await api('PATCH', `/admin/tenants/${tenantId}`, { offlineMode: 'never' })).status, 400);
  });
});

describe('Bảo vệ máy chủ: nén dữ liệu, giới hạn tần suất, dung lượng', () => {
  let device = '';
  let license = '';
  const hdr = () => ({ authorization: `Bearer ${license}`, 'x-device-id': device });

  before(async () => {
    const tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTGUARD', name: 'Shop bảo vệ' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    device = randomUUID();
    license = (await api('POST', '/pos/activate', { code, deviceId: device }, false)).body.token;
  });

  after(() => setPosRateLimit(100000));

  test('máy POS gửi body nén gzip → máy chủ tự giải nén, ghi đủ', async () => {
    const at = new Date().toISOString();
    const rows = Array.from({ length: 120 }, (_, i) => ({ id: `gz-${i}`, created_at: at, updated_at: at, deleted_at: null, version: 1, device_id: device, name: `Khách ${i}`, phone: `09${String(i).padStart(8, '0')}` }));
    const text = JSON.stringify({ entity: 'customers', rows });
    const gz = gzipSync(text);
    assert.ok(gz.length < text.length / 3);
    const res = await fetch(base + '/sync/push', { method: 'POST', headers: { ...hdr(), 'content-type': 'application/json', 'content-encoding': 'gzip' }, body: gz });
    const body = (await res.json()) as any;
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.accepted, 120);
  });

  test('gọi quá nhiều trong 1 phút → 429 + Retry-After (máy khác không bị ảnh hưởng); preflight CORS không tính', async () => {
    setPosRateLimit(5);
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await fetch(base + '/sync/pull?after=0&limit=1', { headers: hdr() })).status);
    assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
    const blocked = await fetch(base + '/sync/pull?after=0&limit=1', { headers: { ...hdr(), origin: 'https://shop.example' } });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    // App điện thoại (khác tên miền) vẫn đọc được 429 nhờ header CORS
    assert.equal(blocked.headers.get('access-control-allow-origin'), '*');
    assert.equal((await fetch(base + '/sync/pull', { method: 'OPTIONS', headers: { ...hdr(), origin: 'https://shop.example' } })).status, 204);
    // Máy khác vẫn gọi bình thường
    assert.equal((await fetch(base + '/sync/pull?after=0&limit=1', { headers: { ...hdr(), 'x-device-id': randomUUID() } })).status, 401);
    setPosRateLimit(100000);
  });

  test('Admin xem dung lượng: database, bảng đồng bộ, top shop', async () => {
    const r = await api('GET', '/admin/storage?refresh=1');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.database.bytes > 0);
    assert.ok(r.body.database.syncBytes > 0);
    assert.ok(r.body.topTenants.some((t: any) => t.code === 'ZZTGUARD' && t.rows >= 120));
    assert.ok(r.body.disk === null || r.body.disk.totalBytes > 0);
    assert.ok(Array.isArray(r.body.warnings));
  });
});

describe('Thiết bị quầy: màn hình khách / hộp QR', () => {
  let device = '';
  let license = '';
  const pos = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${license}`, 'x-device-id': device },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  /** Mở WebSocket như trang /man-hinh-khach: xác thực bằng token thiết bị, gom các tin nhận được. */
  const openScreen = (token: string) =>
    new Promise<{ ws: WebSocket; msgs: any[]; closed: Promise<number> }>((resolve, reject) => {
      const ws = new WebSocket(base.replace('http', 'ws') + '/pos/stream');
      const msgs: any[] = [];
      const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)));
      ws.on('open', () => ws.send(JSON.stringify({ type: 'display-auth', token })));
      ws.on('message', (raw) => {
        const m = JSON.parse(String(raw));
        msgs.push(m);
        if (m.type === 'ready') resolve({ ws, msgs, closed });
      });
      ws.on('error', reject);
      ws.on('close', (code) => code === 4401 && resolve({ ws, msgs, closed }));
    });
  const waitFor = async (pred: () => boolean) => {
    for (let i = 0; i < 50 && !pred(); i++) await new Promise((r) => setTimeout(r, 40));
    assert.ok(pred());
  };

  before(async () => {
    const tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTDISP', name: 'Quán Hộp QR' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    device = randomUUID();
    license = (await api('POST', '/pos/activate', { code, deviceId: device }, false)).body.token;
  });

  test('ghép bằng mã 6 số (dùng một lần) → nhận trạng thái máy POS đẩy lên → quản lý: đổi tên, gỡ', async () => {
    const pair = await pos('POST', '/pos/display/pair');
    assert.equal(pair.status, 200, JSON.stringify(pair.body));
    assert.match(pair.body.code, /^\d{6}$/);
    assert.equal((await api('POST', '/public/display/claim', { code: '000000' === pair.body.code ? '111111' : '000000' }, false)).status, 400);
    const claim = await api('POST', '/public/display/claim', { code: pair.body.code }, false);
    assert.equal(claim.status, 200, JSON.stringify(claim.body));
    assert.equal(claim.body.shopName, 'Quán Hộp QR');
    assert.equal(claim.body.name, 'Hộp QR 1');
    assert.equal((await api('POST', '/public/display/claim', { code: pair.body.code }, false)).status, 400); // đã dùng

    // Máy POS đẩy giỏ hàng trước khi màn hình kết nối → kết nối là nhận ngay trạng thái gần nhất
    const cart = { kind: 'cart', shopName: 'Quán Hộp QR', lines: [{ name: 'Cà phê', qty: 2, total: 50000 }], itemCount: 2, discount: 0, total: 50000 };
    assert.equal((await pos('POST', '/pos/display/state', { state: cart })).body.displays, 0);
    const screen = await openScreen(claim.body.token);
    await waitFor(() => screen.msgs.some((m) => m.type === 'display' && m.state.kind === 'cart'));

    const qr = { kind: 'qr', shopName: 'Quán Hộp QR', amount: 50000, orderCode: 'HD1', bankBin: '970436', bankName: 'Vietcombank', accountNo: '0011001234567', accountName: 'NGUYEN VAN A' };
    assert.equal((await pos('POST', '/pos/display/state', { state: qr })).body.displays, 1);
    await waitFor(() => screen.msgs.some((m) => m.type === 'display' && m.state.kind === 'qr' && m.state.amount === 50000));
    assert.equal((await pos('POST', '/pos/display/state', { state: { kind: 'qr', amount: -1 } })).status, 400);

    const list = await pos('GET', '/pos/display/devices');
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].online, true);
    assert.ok(list.body[0].lastSeenAt);
    const id = list.body[0].id;
    assert.equal((await pos('PATCH', `/pos/display/devices/${id}`, { name: 'Hộp QR quầy 1' })).status, 200);
    assert.equal((await pos('GET', '/pos/display/devices')).body[0].name, 'Hộp QR quầy 1');

    // Gỡ → ngắt kết nối ngay, token cũ không vào lại được
    assert.equal((await pos('DELETE', `/pos/display/devices/${id}`)).status, 200);
    assert.equal(await screen.closed, 4401);
    assert.equal((await pos('GET', '/pos/display/devices')).body.length, 0);
    const again = await openScreen(claim.body.token);
    assert.equal(await again.closed, 4401);
  });

  test('token thiết bị giả / thiếu license → bị từ chối', async () => {
    const fake = await openScreen('abc.def.ghi');
    assert.equal(await fake.closed, 4401);
    assert.equal((await api('POST', '/pos/display/pair', {}, false)).status, 401);
  });
});

describe('Phân cấp tài khoản theo gói', () => {
  let tenantId = '';
  let owner = { email: '', password: '', token: '' };
  let device = '';
  const call = (token: string, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const su = async (sql: string, params: unknown[] = []) => {
    const db = superuserClient();
    await db.connect();
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.end();
    }
  };
  const setPlan = (code: string) =>
    su("UPDATE subscriptions SET plan_id = (SELECT id FROM plans WHERE code = $2) WHERE tenant_id = $1 AND status <> 'cancelled'", [tenantId, code]);
  const posLogin = (email: string, password: string, deviceId = device) => call('', 'POST', '/pos/login', { email, password, deviceId });
  const addCashier = (name: string) => call(owner.token, 'POST', '/portal/staff', { email: `zzt-tier-${randomUUID()}@example.com`, name });

  before(async () => {
    tenantId = (await api('POST', '/admin/tenants', { code: 'ZZTTIER', name: 'Shop Phân Cấp' })).body.id;
    const code = (await api('POST', `/admin/tenants/${tenantId}/activation-codes`)).body.code;
    device = randomUUID();
    await api('POST', '/pos/activate', { code, deviceId: device }, false);
    owner.email = `zzt-tier-owner-${Date.now()}@example.com`;
    owner.password = (await api('POST', `/admin/tenants/${tenantId}/owners`, { email: owner.email, name: 'Chủ Phân Cấp' })).body.password;
    owner.token = (await call('', 'POST', '/portal/auth/login', { email: owner.email, password: owner.password })).body.token;
    await su("INSERT INTO plans (code, name, vertical, price_monthly, price_semiannual, price_yearly, limits, features, is_public) VALUES ('zzt_one', 'ZZT 1 thu ngân', 'retail', 1, 1, 1, $1, '{}', false) ON CONFLICT (code) DO NOTHING", [
      JSON.stringify({ maxPosDevices: 3, maxStaff: 1, maxProducts: null }),
    ]);
  });

  after(async () => {
    await setPlan('retail_pro');
    await su("DELETE FROM plans WHERE code = 'zzt_one'");
  });

  test('gói thấp nhất (Bán lẻ Bình dân): chỉ 1 tài khoản chủ shop — không tạo được thu ngân', async () => {
    const plans = (await api('GET', '/admin/plans')).body as any[];
    assert.equal(plans.find((p) => p.code === 'retail_basic').limits.maxStaff, 0);
    await setPlan('retail_basic');
    const r = await addCashier('Thu ngân A');
    assert.equal(r.status, 409);
    assert.match(r.body.error, /chỉ có 1 tài khoản chủ shop/);
    const staff = (await call(owner.token, 'GET', '/portal/staff')).body as any[];
    assert.deepEqual(staff.map((u) => u.role), ['owner']);
    // Chủ shop vẫn đăng nhập cổng + app bán hàng bình thường
    assert.equal((await call('', 'POST', '/portal/auth/login', { email: owner.email, password: owner.password })).status, 200);
    const pos = await posLogin(owner.email, owner.password);
    assert.equal(pos.status, 200, JSON.stringify(pos.body));
    assert.equal(pos.body.user.role, 'owner');
  });

  test('gói Nâng cao: tạo được thu ngân, thu ngân đăng nhập app bán hàng; hạ gói → thu ngân bị chặn, chủ shop vẫn vào', async () => {
    await setPlan('retail_pro');
    const a = await addCashier('Thu ngân A');
    const b = await addCashier('Thu ngân B');
    assert.deepEqual([a.status, b.status], [201, 201]);
    assert.equal((await posLogin(a.body.email, a.body.password)).status, 200);
    assert.equal((await posLogin(b.body.email, b.body.password)).status, 200);

    // Gói 1 thu ngân: giữ tài khoản tạo sớm nhất, tài khoản sau bị chặn; không tạo / mở khoá thêm được
    await setPlan('zzt_one');
    assert.equal((await posLogin(a.body.email, a.body.password)).status, 200);
    const blocked = await posLogin(b.body.email, b.body.password);
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.error, /tối đa 1 thu ngân/);
    assert.equal((await addCashier('Thu ngân C')).status, 409);
    // Chủ shop khoá A → B được dùng; mở lại A thì vượt gói → 409
    assert.equal((await call(owner.token, 'POST', `/portal/staff/${a.body.id}/active`, { active: false })).status, 200);
    assert.equal((await posLogin(b.body.email, b.body.password)).status, 200);
    assert.equal((await call(owner.token, 'POST', `/portal/staff/${a.body.id}/active`, { active: true })).status, 409);

    // Hạ về gói thấp nhất: mọi thu ngân bị chặn, chủ shop vẫn đăng nhập
    await setPlan('retail_basic');
    const none = await posLogin(b.body.email, b.body.password);
    assert.equal(none.status, 403);
    assert.match(none.body.error, /chỉ có 1 tài khoản chủ shop/);
    assert.equal((await posLogin(owner.email, owner.password)).status, 200);
  });

  test('Admin đặt được maxStaff = 0 cho gói, không cho số âm', async () => {
    const plans = (await api('GET', '/admin/plans')).body as any[];
    const p = plans.find((x) => x.code === 'zzt_one');
    assert.equal((await api('PATCH', `/admin/plans/${p.id}`, { limits: { ...p.limits, maxStaff: -1 } })).status, 400);
    const ok = await api('PATCH', `/admin/plans/${p.id}`, { limits: { ...p.limits, maxStaff: 0 } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });
});

describe('Thông báo đẩy báo tiền (FCM)', () => {
  const shops: { id: string; license: string; device: string; key: string }[] = [];
  const calls: { url: string; init: any }[] = [];
  let sendStatus = 200;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pushToken = (d: (typeof shops)[number], token: string | null) =>
    fetch(base + '/pos/push-token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.license}`, 'x-device-id': d.device },
      body: JSON.stringify({ token }),
    });
  const pay = (s: (typeof shops)[number], amount: number) =>
    fetch(base + '/webhooks/sepay/shop', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Apikey ${s.key}` },
      body: JSON.stringify({ id: `push-${randomUUID()}`, transactionDate: '2026-10-05 10:00:00', content: 'CK HD261005010001', transferType: 'in', transferAmount: amount }),
    });
  const tokenOf = async (s: (typeof shops)[number]) =>
    withTenant(s.id, async (db) => (await db.query('SELECT push_token FROM pos_installations WHERE tenant_id = $1', [s.id])).rows[0]?.push_token ?? null);
  const sends = async (n: number) => {
    for (let i = 0; i < 50 && calls.filter((c) => c.url.includes('messages:send')).length < n; i++) await new Promise((r) => setTimeout(r, 20));
    return calls.filter((c) => c.url.includes('messages:send'));
  };

  before(async () => {
    for (const code of ['ZZTPUSHA', 'ZZTPUSHB']) {
      const id = (await api('POST', '/admin/tenants', { code, name: `Shop ${code}` })).body.id;
      const act = (await api('POST', `/admin/tenants/${id}/activation-codes`)).body.code;
      const device = randomUUID();
      const license = (await api('POST', '/pos/activate', { code: act, deviceId: device }, false)).body.token;
      const key = (await api('POST', `/admin/tenants/${id}/bank-webhook`)).body.apiKey;
      shops.push({ id, license, device, key });
    }
    setFcmAccount({
      project_id: 'pos-test',
      client_email: 'push@pos-test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      token_uri: 'https://oauth.test/token',
    });
    setFcmHttp((async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      if (String(url).startsWith('https://oauth.test')) return new Response(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }));
      return sendStatus === 200
        ? new Response(JSON.stringify({ name: 'projects/pos-test/messages/1' }))
        : new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: sendStatus });
    }) as typeof fetch);
  });

  after(() => {
    setFcmAccount(null);
    setFcmHttp(null);
  });

  test('máy đăng ký token; license máy khác → 401', async () => {
    assert.equal((await pushToken(shops[0]!, 'fcm-token-shop-a-0123456789')).status, 200);
    assert.equal(await tokenOf(shops[0]!), 'fcm-token-shop-a-0123456789');
    const wrong = await fetch(base + '/pos/push-token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${shops[0]!.license}`, 'x-device-id': randomUUID() },
      body: JSON.stringify({ token: 'fcm-token-khac-0123456789' }),
    });
    assert.equal(wrong.status, 401);
  });

  test('tiền vào shop A → gửi FCM ưu tiên cao kèm chuỗi đoạn âm; shop B không có token → không gửi', async () => {
    calls.length = 0;
    await pay(shops[1]!, 50_000);
    await pay(shops[0]!, 150_000);
    const sent = await sends(1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.url, 'https://fcm.googleapis.com/v1/projects/pos-test/messages:send');
    assert.equal(sent[0]!.init.headers.authorization, 'Bearer ya29.test');
    const msg = JSON.parse(sent[0]!.init.body).message;
    assert.equal(msg.token, 'fcm-token-shop-a-0123456789');
    assert.equal(msg.android.priority, 'high');
    assert.deepEqual(msg.data, { type: 'bank', amount: '150000', orderCode: 'HD261005010001', clips: 'da_nhan,h1,n50,nghin,dong' });

    // JWT gửi Google ký đúng khoá service account
    const oauth = calls.find((c) => c.url === 'https://oauth.test/token')!;
    const [h, p, sig] = new URLSearchParams(oauth.init.body).get('assertion')!.split('.');
    assert.ok(cryptoVerify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(sig!, 'base64url')));
    assert.equal(JSON.parse(Buffer.from(p!, 'base64url').toString()).scope, 'https://www.googleapis.com/auth/firebase.messaging');
  });

  test('máy đã gỡ app (UNREGISTERED) → bỏ token; máy tự gửi null → bỏ token', async () => {
    calls.length = 0;
    sendStatus = 404;
    await pay(shops[0]!, 20_000);
    await sends(1);
    for (let i = 0; i < 50 && (await tokenOf(shops[0]!)) !== null; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(await tokenOf(shops[0]!), null);
    sendStatus = 200;

    await pushToken(shops[0]!, 'fcm-token-shop-a-0123456789');
    await pushToken(shops[0]!, null);
    assert.equal(await tokenOf(shops[0]!), null);
  });
});
