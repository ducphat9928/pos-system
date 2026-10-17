/**
 * Mỗi cửa hàng một file dữ liệu riêng trên máy: <userData>/pos-<tenantId>.sqlite.
 * Trước đây cả máy dùng chung pos.sqlite → đăng xuất shop A, đăng nhập shop B vẫn thấy sản phẩm của A,
 * và dữ liệu chưa đồng bộ của A bị đẩy lên cloud vào shop B.
 *
 * - shops.json ghi file đang mở + file của từng cửa hàng. Chưa có → mở pos.sqlite (máy cài từ bản cũ):
 *   file đó gắn với cửa hàng đầu tiên đăng nhập (setting `shop_tenant_id`).
 * - Đăng nhập cửa hàng khác: chép mã máy, license, cấu hình phần cứng (máy in, ngăn kéo…) sang shops.json
 *   (`carry`), đổi file đang mở rồi khởi động lại app — lần mở sau ghi `carry` vào file mới.
 *   File cũ giữ nguyên: quay lại cửa hàng cũ thì dữ liệu (kể cả đơn chưa đồng bộ) vẫn còn.
 *
 * Không import electron để chạy được test bằng node:test.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, openDatabase } from './db/database';

const REGISTRY_FILE = 'shops.json';
const LEGACY_FILE = 'pos.sqlite';
const BOUND_KEY = 'shop_tenant_id';
/** Của máy, không của cửa hàng — luôn ghi đè sang file mới. */
const MACHINE_KEYS = ['device_id', 'license_token', 'license_server_url', 'license_max_seen', 'license_last_refresh', 'pos_user'];
/** Cấu hình phần cứng của máy: chỉ chép khi file của cửa hàng kia chưa có (cửa hàng đó có thể đã cài riêng). */
const HARDWARE_KEYS = ['printer_settings', 'kitchen_printer', 'label_settings', 'cup_label', 'counter_devices'];
/** Xoá khỏi file cũ khi chuyển đi: file đó không còn là "đang đăng nhập". */
const SIGN_IN_KEYS = ['license_token', 'pos_user', 'license_revoked', 'license_unlock_token', 'license_soft_bypass_date'];

interface Registry {
  active: string;
  tenants: Record<string, string>;
  carry?: { machine: Record<string, string>; hardware: Record<string, string> };
}

export interface ShopDb {
  dbPath: string;
  /** Sao lưu tự động của từng cửa hàng để riêng (pos.sqlite cũ vẫn dùng backups/). */
  backupDir: string;
}

let userDataDir = '';

function readRegistry(dir: string): Registry {
  const path = join(dir, REGISTRY_FILE);
  if (!existsSync(path)) return { active: LEGACY_FILE, tenants: {} };
  try {
    const r = JSON.parse(readFileSync(path, 'utf8')) as Registry;
    return { active: r.active || LEGACY_FILE, tenants: r.tenants ?? {}, carry: r.carry };
  } catch (err) {
    console.error('[shop-db] shops.json hỏng, mở pos.sqlite:', (err as Error).message);
    return { active: LEGACY_FILE, tenants: {} };
  }
}

function writeRegistry(dir: string, r: Registry): void {
  const path = join(dir, REGISTRY_FILE);
  writeFileSync(`${path}.part`, JSON.stringify(r, null, 2));
  renameSync(`${path}.part`, path);
}

function settingsOf(db: DatabaseSync, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const get = db.prepare('SELECT value FROM settings WHERE key = ?');
  for (const k of keys) {
    const row = get.get(k) as { value: string } | undefined;
    if (row) out[k] = row.value;
  }
  return out;
}

function fileFor(tenantId: string): string {
  return `pos-${tenantId.replace(/[^A-Za-z0-9-]/g, '')}.sqlite`;
}

/** Mở file dữ liệu của cửa hàng đang dùng trên máy (lúc khởi động app). */
export function openShopDatabase(dir: string): ShopDb {
  userDataDir = dir;
  const reg = readRegistry(dir);
  const carry = reg.carry;
  const dbPath = join(dir, reg.active);
  openDatabase(dbPath, (db) => {
    if (!carry) return;
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING');
    for (const [k, v] of Object.entries(carry.machine)) upsert.run(k, v);
    for (const [k, v] of Object.entries(carry.hardware)) insert.run(k, v);
  });
  if (carry) writeRegistry(dir, { active: reg.active, tenants: reg.tenants });
  const backupDir = reg.active === LEGACY_FILE ? join(dir, 'backups') : join(dir, 'backups', reg.active.replace(/\.sqlite$/, ''));
  return { dbPath, backupDir };
}

/** Cửa hàng mà file đang mở thuộc về; null = file chưa gắn (máy mới, hoặc pos.sqlite từ bản cũ). */
export function boundTenant(): string | null {
  return settingsOf(getDb(), [BOUND_KEY])[BOUND_KEY] ?? null;
}

/**
 * Gọi sau khi đăng nhập / kích hoạt thành công (license đã lưu vào file đang mở).
 * Trả `true` khi đã chuyển sang file của cửa hàng khác — người gọi phải khởi động lại app.
 */
export function bindShop(tenantId: string): boolean {
  const db = getDb();
  const reg = readRegistry(userDataDir);
  const bound = boundTenant();
  if (!bound || bound === tenantId) {
    if (!bound) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(BOUND_KEY, tenantId);
    if (reg.tenants[tenantId] !== reg.active) writeRegistry(userDataDir, { ...reg, tenants: { ...reg.tenants, [tenantId]: reg.active } });
    return false;
  }

  const target = reg.tenants[tenantId] ?? fileFor(tenantId);
  // shop_tenant_id đi cùng: file mới chưa từng mở cũng gắn ngay với cửa hàng này.
  const carry = { machine: { ...settingsOf(db, MACHINE_KEYS), [BOUND_KEY]: tenantId }, hardware: settingsOf(db, HARDWARE_KEYS) };
  writeRegistry(userDataDir, { active: target, tenants: { ...reg.tenants, [bound]: reg.active, [tenantId]: target }, carry });
  const del = db.prepare('DELETE FROM settings WHERE key = ?');
  for (const k of SIGN_IN_KEYS) del.run(k);
  return true;
}
