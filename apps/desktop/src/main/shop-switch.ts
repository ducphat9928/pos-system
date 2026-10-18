/**
 * Mỗi cửa hàng một file dữ liệu riêng trên máy — phần dùng chung cho desktop (shop-db.ts, file trên đĩa)
 * và mobile (worker, file trong OPFS). Không import node:* để chạy được cả trong trình duyệt.
 *
 * - Sổ đăng ký (registry) ghi file đang mở + file của từng cửa hàng. Chưa có → mở file cũ (`legacy`):
 *   file đó gắn với cửa hàng đầu tiên đăng nhập (setting `shop_tenant_id`).
 * - Đăng nhập cửa hàng khác: chép mã máy, license, cấu hình phần cứng (máy in, ngăn kéo…) vào sổ (`carry`),
 *   đổi file đang mở rồi khởi động lại app — lần mở sau ghi `carry` vào file mới.
 *   File cũ giữ nguyên: quay lại cửa hàng cũ thì dữ liệu (kể cả đơn chưa đồng bộ) vẫn còn.
 * - File chưa gắn mà đã kéo dữ liệu về: không biết của cửa hàng nào (bản cũ dùng chung một file cho mọi cửa hàng
 *   → có thể lẫn dữ liệu cửa hàng trước) → sang file mới kéo lại từ đầu, trừ khi còn dữ liệu chưa đồng bộ.
 */
import type { DatabaseSync } from 'node:sqlite';
import { getDb, openDatabase } from './db/database';
import { ENTITIES } from './sync-apply';

const BOUND_KEY = 'shop_tenant_id';
const CURSOR_KEY = 'sync_pull_cursor';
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

export interface ShopFiles {
  /** Đọc / ghi sổ đăng ký (JSON). `read` trả null khi chưa có. */
  read(): string | null;
  write(json: string): void;
  /** Tên file dữ liệu từ bản cũ (trước khi tách theo cửa hàng). */
  legacy: string;
  /** Tên file của một cửa hàng, vd pos-<tenantId>.sqlite. */
  fileFor(tenantId: string): string;
  /** Tên file → đường dẫn mở database. */
  path(file: string): string;
}

let files: ShopFiles | null = null;

function readRegistry(f: ShopFiles): Registry {
  const raw = f.read();
  if (raw === null) return { active: f.legacy, tenants: {} };
  try {
    const r = JSON.parse(raw) as Registry;
    return { active: r.active || f.legacy, tenants: r.tenants ?? {}, carry: r.carry };
  } catch (err) {
    console.error(`[shop-db] sổ cửa hàng hỏng, mở ${f.legacy}:`, (err as Error).message);
    return { active: f.legacy, tenants: {} };
  }
}

const writeRegistry = (f: ShopFiles, r: Registry) => f.write(JSON.stringify(r, null, 2));

function settingsOf(db: DatabaseSync, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const get = db.prepare('SELECT value FROM settings WHERE key = ?');
  for (const k of keys) {
    const row = get.get(k) as { value: string } | undefined;
    if (row) out[k] = row.value;
  }
  return out;
}

/** Ký tự an toàn cho tên file. */
export const safeTenant = (tenantId: string) => tenantId.replace(/[^A-Za-z0-9-]/g, '');

/** Mở file dữ liệu của cửa hàng đang dùng trên máy (lúc khởi động app). Trả tên file đang mở. */
export function openShopFile(f: ShopFiles): string {
  files = f;
  const reg = readRegistry(f);
  const carry = reg.carry;
  openDatabase(f.path(reg.active), (db) => {
    if (!carry) return;
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING');
    for (const [k, v] of Object.entries(carry.machine)) upsert.run(k, v);
    for (const [k, v] of Object.entries(carry.hardware)) insert.run(k, v);
  });
  if (carry) writeRegistry(f, { active: reg.active, tenants: reg.tenants });
  return reg.active;
}

/** Cửa hàng mà file đang mở thuộc về; null = file chưa gắn (máy mới, hoặc file từ bản cũ). */
export function boundTenant(): string | null {
  return settingsOf(getDb(), [BOUND_KEY])[BOUND_KEY] ?? null;
}

/** File chưa gắn nhưng đã kéo dữ liệu từ máy chủ, và mọi thứ đã đồng bộ hết → bỏ được, kéo lại vào file mới. */
function unknownSyncedData(db: DatabaseSync): boolean {
  if (!Number(settingsOf(db, [CURSOR_KEY])[CURSOR_KEY] ?? 0)) return false;
  return ENTITIES.every((e) => !db.prepare(`SELECT 1 FROM ${e} WHERE dirty = 1 LIMIT 1`).get());
}

/**
 * Gọi sau khi đăng nhập / kích hoạt thành công (license đã lưu vào file đang mở).
 * Trả `true` khi đã chuyển sang file của cửa hàng khác — người gọi phải khởi động lại app.
 */
export function bindShop(tenantId: string): boolean {
  if (!files) throw new Error('Chưa mở file dữ liệu cửa hàng');
  const f = files;
  const db = getDb();
  const reg = readRegistry(f);
  const bound = boundTenant();
  if (bound === tenantId || (!bound && !unknownSyncedData(db))) {
    if (!bound) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(BOUND_KEY, tenantId);
    if (reg.tenants[tenantId] !== reg.active) writeRegistry(f, { ...reg, tenants: { ...reg.tenants, [tenantId]: reg.active } });
    return false;
  }

  const target = reg.tenants[tenantId] ?? f.fileFor(tenantId);
  // shop_tenant_id đi cùng: file mới chưa từng mở cũng gắn ngay với cửa hàng này.
  const carry = { machine: { ...settingsOf(db, MACHINE_KEYS), [BOUND_KEY]: tenantId }, hardware: settingsOf(db, HARDWARE_KEYS) };
  // File chưa gắn bị bỏ lại trên đĩa, không ghi vào sổ của cửa hàng nào
  const tenants = bound ? { ...reg.tenants, [bound]: reg.active } : reg.tenants;
  writeRegistry(f, { active: target, tenants: { ...tenants, [tenantId]: target }, carry });
  const del = db.prepare('DELETE FROM settings WHERE key = ?');
  for (const k of SIGN_IN_KEYS) del.run(k);
  return true;
}

/** Số bản ghi trên máy chưa đẩy lên máy chủ (gồm thông tin cửa hàng sửa ở máy này). */
export function unsyncedCount(db: DatabaseSync = getDb()): number {
  const rows = ENTITIES.reduce((n, e) => n + (db.prepare(`SELECT COUNT(*) AS n FROM ${e} WHERE dirty = 1`).get() as { n: number }).n, 0);
  return rows + (settingsOf(db, ['shop_settings_dirty'])['shop_settings_dirty'] === '1' ? 1 : 0);
}

/**
 * "Tải lại dữ liệu từ máy chủ": file đang mở của cửa hàng này bị lẫn dữ liệu (vd bản cũ dùng chung file với cửa hàng trước)
 * → mở file trống mới cho cửa hàng, lần mở sau kéo lại từ đầu. Chỉ khi đã kéo về ít nhất một lần và mọi thứ đã đồng bộ —
 * không thì mất đơn / sửa đổi chưa lên máy chủ. File cũ để nguyên trên đĩa (ra khỏi sổ) phòng cần cứu.
 * Người gọi khởi động lại app.
 */
export function resetShopFile(): void {
  if (!files) throw new Error('Chưa mở file dữ liệu cửa hàng');
  const f = files;
  const db = getDb();
  const tenantId = boundTenant();
  if (!tenantId) throw new Error('Máy chưa gắn với cửa hàng nào — đăng nhập trước');
  if (!Number(settingsOf(db, [CURSOR_KEY])[CURSOR_KEY] ?? 0)) throw new Error('Máy chưa từng tải dữ liệu từ máy chủ — không có gì để tải lại');
  const n = unsyncedCount(db);
  if (n) throw new Error(`Còn ${n} thay đổi chưa đồng bộ lên máy chủ — bấm "Đồng bộ ngay" cho xong rồi thử lại`);
  const reg = readRegistry(f);
  // Tên mới (kèm thời điểm) để không mở lại đúng file cũ
  const target = f.fileFor(`${tenantId}-${Date.now()}`);
  // Vẫn là cửa hàng này → mang theo cả mã mở khoá / dùng tạm hôm nay
  const machine = settingsOf(db, [...MACHINE_KEYS, 'license_unlock_token', 'license_soft_bypass_date']);
  const carry = { machine: { ...machine, [BOUND_KEY]: tenantId }, hardware: settingsOf(db, HARDWARE_KEYS) };
  writeRegistry(f, { active: target, tenants: { ...reg.tenants, [tenantId]: target }, carry });
}
