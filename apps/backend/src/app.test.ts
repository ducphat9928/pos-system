/**
 * Kiểm thử tích hợp với Postgres thật (cần đã chạy pnpm db:setup && pnpm db:seed).
 * Dữ liệu thử dùng mã shop bắt đầu bằng ZZT và được xoá khi xong.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { createApp } from './app.js';
import { config } from './config.js';
import { pool, withAdmin, withTenant } from './db/pool.js';

let base = '';
let token = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function api(method: string, path: string, body?: unknown, auth = true) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(auth && token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function cleanup() {
  await withAdmin(async (db) => {
    await db.query("DELETE FROM pos_installations WHERE tenant_id IN (SELECT id FROM tenants WHERE code LIKE 'ZZT%')");
    await db.query("DELETE FROM tenants WHERE code LIKE 'ZZT%'");
  });
}

before(async () => {
  await cleanup();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await cleanup();
  server.close();
  await pool.end();
});

describe('Health & đăng nhập', () => {
  test('health báo DB đang chạy', async () => {
    const r = await api('GET', '/health', undefined, false);
    assert.equal(r.status, 200);
    assert.equal(r.body.db, 'up');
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

  test('id sai định dạng → 400, không tồn tại → 404', async () => {
    assert.equal((await api('GET', '/admin/tenants/abc')).status, 400);
    assert.equal((await api('GET', '/admin/tenants/00000000-0000-0000-0000-000000000000')).status, 404);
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
  });

  test('gói sai cấu trúc tính năng → 400', async () => {
    const r = await api('POST', '/admin/plans', { code: 'x_bad', name: 'Sai', vertical: 'retail', priceMonthly: 1, priceSemiannual: 1, priceYearly: 1, limits: {}, features: {} });
    assert.equal(r.status, 400);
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
        await db.query('INSERT INTO pos_installations (tenant_id, device_id, machine_name) VALUES ($1, gen_random_uuid(), $2)', [t.rows[0]!.id, `May ${code}`]);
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
      withTenant(a, (db) => db.query('INSERT INTO pos_installations (tenant_id, device_id) VALUES ($1, gen_random_uuid())', [b])),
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
