import type { SyncStatus } from '@shared/ipc';
import { getDb, transaction } from './db/database';
import { getLicenseState, posRequest } from './license';

/**
 * Đồng bộ SQLite ↔ cloud (backend /sync, bước H).
 * - Đẩy: các dòng dirty = 1 theo thứ tự bảng cha → con, mỗi lần tối đa 200 dòng; đẩy xong mới xoá cờ dirty
 *   (chỉ khi dòng chưa bị sửa thêm trong lúc gửi).
 * - Kéo: bản ghi do máy khác của shop ghi, theo con trỏ seq; bản mới hơn (updated_at, version) thắng.
 *   Tồn kho products.stock_qty KHÔNG lấy từ máy khác mà tính lại = tổng stock_movements (luôn đúng khi nhiều máy cùng bán).
 * - Shop bị khoá cứng: máy chủ trả 402 → tạm dừng đẩy, dữ liệu vẫn dirty → gia hạn xong tự đẩy bù.
 * Offline-first: lỗi mạng chỉ ghi trạng thái, thử lại lượt sau.
 */

/** Thứ tự cha → con (khoá ngoại). */
const ENTITIES = [
  'categories',
  'products',
  'product_serials',
  'staff',
  'customers',
  'orders',
  'order_items',
  'payments',
  'stock_movements',
  'cash_entries',
] as const;
type Entity = (typeof ENTITIES)[number];

const BATCH = 200;
const INTERVAL_MS = 30_000;
const CURSOR_KEY = 'sync_pull_cursor';
const LAST_KEY = 'sync_last_at';

const status: Omit<SyncStatus, 'pending'> = { enabled: false, running: false, lastSyncAt: null, lastError: null, blocked: null, conflicts: 0 };
let timer: NodeJS.Timeout | null = null;

function setting(key: string): string | null {
  const r = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return r?.value ?? null;
}
function setSetting(key: string, value: string): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

const columnCache = new Map<Entity, string[]>();
function columns(entity: Entity): string[] {
  let cols = columnCache.get(entity);
  if (!cols) {
    cols = (getDb().prepare(`PRAGMA table_info(${entity})`).all() as { name: string }[]).map((c) => c.name).filter((c) => c !== 'dirty');
    columnCache.set(entity, cols);
  }
  return cols;
}

export function pendingCount(): number {
  return ENTITIES.reduce((n, e) => n + (getDb().prepare(`SELECT COUNT(*) AS n FROM ${e} WHERE dirty = 1`).get() as { n: number }).n, 0);
}

const request = <T>(method: 'GET' | 'POST', path: string, body?: unknown) => posRequest<T>(method, path, body, 'Không kết nối được máy chủ');
/** Mã HTTP của lỗi từ posRequest (0 = mất mạng). */
const httpStatus = (err: unknown) => (err as { status?: number }).status ?? 0;

async function push(): Promise<void> {
  const db = getDb();
  for (const entity of ENTITIES) {
    for (;;) {
      const rows = db.prepare(`SELECT * FROM ${entity} WHERE dirty = 1 ORDER BY updated_at LIMIT ${BATCH}`).all() as Record<string, unknown>[];
      if (!rows.length) break;
      await request('POST', '/sync/push', { entity, rows });
      const clear = db.prepare(`UPDATE ${entity} SET dirty = 0 WHERE id = ? AND updated_at = ? AND version = ?`);
      transaction(() => {
        for (const r of rows) clear.run(r['id'] as string, r['updated_at'] as string, r['version'] as number);
      });
      if (rows.length < BATCH) break;
    }
  }
}

/** Áp một trang bản ghi kéo về. Trả về số dòng đã ghi. */
function apply(rows: { entity: string; data: Record<string, unknown> }[]): number {
  const db = getDb();
  const order = new Map(ENTITIES.map((e, i) => [e, i]));
  const sorted = rows.filter((r) => order.has(r.entity as Entity)).sort((a, b) => order.get(a.entity as Entity)! - order.get(b.entity as Entity)!);
  const touchedProducts = new Set<string>();
  let written = 0;

  // Trang kéo về có thể chứa dòng con trước khi có dòng cha (cha bị sửa sau → seq lớn hơn).
  // Tắt kiểm khoá ngoại trong lúc áp (PRAGMA chỉ đổi được ngoài transaction; code đồng bộ nên không xen lẫn).
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(() => {
      for (const { entity: e, data } of sorted) {
        const entity = e as Entity;
        const id = String(data['id'] ?? '');
        if (!id) continue;
        const local = db.prepare(`SELECT updated_at, version FROM ${entity} WHERE id = ?`).get(id) as { updated_at: string; version: number } | undefined;
        const remoteAt = String(data['updated_at']);
        const remoteVer = Number(data['version']);
        if (local && (local.updated_at > remoteAt || (local.updated_at === remoteAt && local.version >= remoteVer))) continue;

        const cols = columns(entity).filter((c) => c in data && !(entity === 'products' && c === 'stock_qty'));
        const values = cols.map((c) => {
          const v = data[c];
          return v === undefined ? null : typeof v === 'object' && v !== null ? JSON.stringify(v) : (v as string | number | null);
        });
        const update = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
        try {
          transaction(() =>
            db
              .prepare(
                `INSERT INTO ${entity} (${cols.join(', ')}, dirty) VALUES (${cols.map(() => '?').join(', ')}, 0)
                 ON CONFLICT(id) DO UPDATE SET ${update.join(', ')}, dirty = 0`,
              )
              .run(...values),
          );
          written++;
          if (entity === 'products') touchedProducts.add(id);
          if (entity === 'stock_movements' && typeof data['product_id'] === 'string') touchedProducts.add(data['product_id']);
        } catch (err) {
          // Trùng khoá duy nhất với dữ liệu máy này (vd cùng SKU tạo ở hai máy) → bỏ qua, báo số lượng.
          status.conflicts++;
          console.warn(`[sync] bỏ qua ${entity}/${id}:`, (err as Error).message);
        }
      }
      const recompute = db.prepare(
        `UPDATE products SET stock_qty = (SELECT COALESCE(SUM(qty_change), 0) FROM stock_movements m WHERE m.product_id = products.id AND m.deleted_at IS NULL)
         WHERE id = ?`,
      );
      for (const pid of touchedProducts) recompute.run(pid);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  return written;
}

async function pull(): Promise<number> {
  let total = 0;
  for (;;) {
    const after = Number(setting(CURSOR_KEY) ?? 0);
    const res = await request<{ rows: { entity: string; data: Record<string, unknown> }[]; cursor: number; hasMore: boolean }>(
      'GET',
      `/sync/pull?after=${after}&limit=500`,
    );
    total += apply(res.rows);
    setSetting(CURSOR_KEY, String(res.cursor));
    if (!res.hasMore) return total;
  }
}

async function run(): Promise<void> {
  const lic = getLicenseState();
  status.enabled = lic.status === 'active' && lic.claims.features.cloudSync;
  if (!status.enabled || status.running) return;
  status.running = true;
  try {
    status.blocked = null;
    try {
      await push();
    } catch (err) {
      if (httpStatus(err) !== 402) throw err;
      status.blocked = (err as Error).message; // khoá cứng: vẫn kéo về được
    }
    await pull();
    status.lastError = null;
    const now = new Date().toISOString();
    status.lastSyncAt = now;
    setSetting(LAST_KEY, now);
  } catch (err) {
    if ([402, 403].includes(httpStatus(err))) status.blocked = (err as Error).message;
    else status.lastError = (err as Error).message;
  } finally {
    status.running = false;
  }
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run().finally(() => schedule(INTERVAL_MS)), ms);
}

export function startSync(): void {
  status.lastSyncAt = setting(LAST_KEY);
  schedule(8_000);
}

/** Đồng bộ ngay (nút "Đồng bộ ngay", máy khác vừa đẩy dữ liệu qua realtime). */
export async function syncNow(): Promise<SyncStatus> {
  if (timer) clearTimeout(timer);
  await run();
  schedule(INTERVAL_MS);
  return getSyncStatus();
}

export function pokeSync(): void {
  schedule(1_000);
}

export function getSyncStatus(): SyncStatus {
  return { ...status, pending: pendingCount() };
}
