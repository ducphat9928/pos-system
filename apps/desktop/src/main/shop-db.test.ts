/**
 * Mỗi cửa hàng một file dữ liệu (shop-db.ts): đổi cửa hàng không thấy dữ liệu của nhau, mã máy + license đi theo.
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { closeDatabase, getDb, getDeviceId } from './db/database';
import { bindShop, boundTenant, openShopDatabase, resetShopFile } from './shop-db';

let dir = '';
beforeEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(tmpdir(), 'pos-shop-db-test-'));
});
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const setting = (k: string) => (getDb().prepare('SELECT value FROM settings WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
const set = (k: string, v: string) => getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const addCategory = (name: string) =>
  getDb()
    .prepare("INSERT INTO categories (id, name, created_at, updated_at, version, device_id) VALUES (?, ?, '2026-01-01', '2026-01-01', 1, 'd')")
    .run(name, name);
const categories = () => (getDb().prepare('SELECT name FROM categories').all() as { name: string }[]).map((r) => r.name);

/** Mô phỏng app.relaunch(): đóng rồi mở lại theo shops.json. */
function relaunch() {
  closeDatabase();
  return openShopDatabase(dir);
}

test('máy cũ chưa có shops.json: mở pos.sqlite, gắn với cửa hàng đăng nhập đầu tiên', () => {
  const { dbPath, backupDir } = openShopDatabase(dir);
  assert.equal(dbPath, join(dir, 'pos.sqlite'));
  assert.equal(backupDir, join(dir, 'backups'));
  assert.equal(boundTenant(), null);
  assert.equal(bindShop('spa'), false);
  assert.equal(boundTenant(), 'spa');
  assert.equal(bindShop('spa'), false);
});

test('file cũ chưa gắn đã kéo dữ liệu về (có thể của cửa hàng khác): sang file mới, kéo lại từ đầu', () => {
  openShopDatabase(dir);
  addCategory('Sữa');
  getDb().prepare('UPDATE categories SET dirty = 0').run();
  set('sync_pull_cursor', '42');
  set('license_token', 'token-nail');
  set('printer_settings', 'may-in');

  assert.equal(bindShop('nail'), true);
  const { dbPath } = relaunch();
  assert.equal(dbPath, join(dir, 'pos-nail.sqlite'));
  assert.deepEqual(categories(), []);
  assert.equal(boundTenant(), 'nail');
  assert.equal(setting('license_token'), 'token-nail');
  assert.equal(setting('printer_settings'), 'may-in');
  assert.equal(setting('sync_pull_cursor'), null);
  assert.equal(bindShop('nail'), false);
});

test('file cũ chưa gắn còn dữ liệu chưa đồng bộ: giữ file, gắn với cửa hàng đang đăng nhập', () => {
  openShopDatabase(dir);
  addCategory('Gội đầu');
  getDb().prepare('UPDATE categories SET dirty = 1').run();
  set('sync_pull_cursor', '42');

  assert.equal(bindShop('spa'), false);
  assert.equal(boundTenant(), 'spa');
  assert.deepEqual(categories(), ['Gội đầu']);
});

test('đăng nhập cửa hàng khác: sang file riêng, không thấy dữ liệu cũ, mã máy + license + máy in đi theo', () => {
  openShopDatabase(dir);
  bindShop('spa');
  addCategory('Gội đầu');
  const device = getDeviceId();
  set('license_token', 'token-tap-hoa');
  set('printer_settings', '{"name":"XP-80"}');
  set('sync_pull_cursor', '42');

  assert.equal(bindShop('tap-hoa'), true);
  assert.equal(setting('license_token'), null, 'file cũ không còn đăng nhập');

  const { dbPath, backupDir } = relaunch();
  assert.equal(dbPath, join(dir, 'pos-tap-hoa.sqlite'));
  assert.equal(backupDir, join(dir, 'backups', 'pos-tap-hoa'));
  assert.deepEqual(categories(), []);
  assert.equal(getDeviceId(), device);
  assert.equal(setting('license_token'), 'token-tap-hoa');
  assert.equal(setting('printer_settings'), '{"name":"XP-80"}');
  assert.equal(setting('sync_pull_cursor'), null, 'con trỏ đồng bộ của cửa hàng cũ không đi theo');
  assert.equal(boundTenant(), 'tap-hoa');

  // Lần mở sau không ghi đè lại (carry đã dùng xong)
  set('license_token', 'token-moi');
  relaunch();
  assert.equal(setting('license_token'), 'token-moi');
});

test('quay lại cửa hàng cũ: mở lại đúng file cũ, dữ liệu còn nguyên, giữ cấu hình máy in riêng', () => {
  openShopDatabase(dir);
  bindShop('spa');
  addCategory('Gội đầu');
  set('printer_settings', 'may-in-spa');
  bindShop('tap-hoa');
  relaunch();
  addCategory('Nước ngọt');
  set('printer_settings', 'may-in-tap-hoa');
  set('license_token', 'token-spa');

  assert.equal(bindShop('spa'), true);
  const { dbPath } = relaunch();
  assert.equal(dbPath, join(dir, 'pos.sqlite'));
  assert.deepEqual(categories(), ['Gội đầu']);
  assert.equal(setting('license_token'), 'token-spa');
  assert.equal(setting('printer_settings'), 'may-in-spa');
  assert.ok(existsSync(join(dir, 'pos-tap-hoa.sqlite')));
});

test('tải lại dữ liệu từ máy chủ: còn dữ liệu chưa đồng bộ / chưa từng kéo về thì chặn', () => {
  openShopDatabase(dir);
  bindShop('nail');
  assert.throws(() => resetShopFile(), /chưa từng tải dữ liệu/);
  set('sync_pull_cursor', '42');
  addCategory('Bánh kẹo'); // dirty = 1 mặc định
  assert.throws(() => resetShopFile(), /chưa đồng bộ/);
  getDb().prepare('UPDATE categories SET dirty = 0').run();
  set('shop_settings_dirty', '1');
  assert.throws(() => resetShopFile(), /chưa đồng bộ/);
});

test('tải lại dữ liệu từ máy chủ: sang file trống của cùng cửa hàng, giữ license + máy in, file cũ còn trên đĩa', () => {
  const first = openShopDatabase(dir);
  bindShop('nail');
  addCategory('Bánh kẹo');
  getDb().prepare('UPDATE categories SET dirty = 0').run();
  set('sync_pull_cursor', '42');
  set('license_token', 'token-nail');
  set('printer_settings', 'may-in');

  resetShopFile();
  const { dbPath } = relaunch();
  assert.notEqual(dbPath, first.dbPath);
  assert.match(dbPath, /pos-nail-\d+\.sqlite$/);
  assert.deepEqual(categories(), []);
  assert.equal(boundTenant(), 'nail');
  assert.equal(setting('license_token'), 'token-nail');
  assert.equal(setting('printer_settings'), 'may-in');
  assert.equal(setting('sync_pull_cursor'), null);
  assert.ok(existsSync(first.dbPath));
  // Đăng nhập lại đúng cửa hàng: vẫn ở file mới
  assert.equal(bindShop('nail'), false);
});
