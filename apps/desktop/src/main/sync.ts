import type { SyncStatus } from '@shared/ipc';
import { getDb, transaction } from './db/database';
import { applyPulled, ENTITIES, mergeCount, recentMerges } from './sync-apply';
import { downloadMissingImages, uploadImages } from './product-images';
import { getLicenseState, posRequest } from './license';
import { applyRemoteShopSettings, markShopSettingsSent, pendingShopSettings } from './repos/settings';
import type { ShopSettings } from '@shared/ipc';
import { nextSyncDelay } from './sync-schedule';

/**
 * Đồng bộ SQLite ↔ cloud (backend /sync, bước H).
 * - Đẩy: các dòng dirty = 1 theo thứ tự bảng cha → con, mỗi lần tối đa 200 dòng; đẩy xong mới xoá cờ dirty
 *   (chỉ khi dòng chưa bị sửa thêm trong lúc gửi).
 * - Kéo: bản ghi do máy khác của shop ghi, theo con trỏ seq; bản mới hơn (updated_at, version) thắng.
 *   Trùng SKU / mã vạch / serial / SĐT / tên danh mục giữa hai máy → gộp về bản tạo trước (src/main/sync-apply.ts).
 *   Tồn kho products.stock_qty KHÔNG lấy từ máy khác mà tính lại = tổng stock_movements (luôn đúng khi nhiều máy cùng bán).
 * - Shop bị khoá cứng: máy chủ trả 402 → tạm dừng đẩy, dữ liệu vẫn dirty → gia hạn xong tự đẩy bù.
 * Offline-first: lỗi mạng chỉ ghi trạng thái, thử lại lượt sau.
 */

const BATCH = 200;
const CURSOR_KEY = 'sync_pull_cursor';
const LAST_KEY = 'sync_last_at';

const status: Omit<SyncStatus, 'pending' | 'merged' | 'recentMerges'> = { enabled: false, running: false, lastSyncAt: null, lastError: null, blocked: null, conflicts: 0 };
let timer: NodeJS.Timeout | null = null;
/** Số lượt lỗi liên tiếp (mất mạng, máy chủ quá tải) — để lùi dần nhịp đồng bộ. */
let failures = 0;

function setting(key: string): string | null {
  const r = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return r?.value ?? null;
}
function setSetting(key: string, value: string): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function pendingCount(): number {
  return ENTITIES.reduce((n, e) => n + (getDb().prepare(`SELECT COUNT(*) AS n FROM ${e} WHERE dirty = 1`).get() as { n: number }).n, 0);
}

const request = <T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => posRequest<T>(method, path, body, 'Không kết nối được máy chủ');
/** Mã HTTP của lỗi từ posRequest (0 = mất mạng). */
const httpStatus = (err: unknown) => (err as { status?: number }).status ?? 0;

async function push(): Promise<void> {
  const db = getDb();
  for (const entity of ENTITIES) {
    for (;;) {
      const rows = db.prepare(`SELECT * FROM ${entity} WHERE dirty = 1 ORDER BY updated_at LIMIT ${BATCH}`).all() as Record<string, unknown>[];
      if (!rows.length) break;
      // Ảnh sản phẩm lên trước để máy khác kéo sản phẩm về là tải được ảnh
      if (entity === 'products') await uploadImages(rows.map((r) => r['image']).filter((x): x is string => typeof x === 'string'));
      await request('POST', '/sync/push', { entity, rows });
      const clear = db.prepare(`UPDATE ${entity} SET dirty = 0 WHERE id = ? AND updated_at = ? AND version = ?`);
      transaction(() => {
        for (const r of rows) clear.run(r['id'] as string, r['updated_at'] as string, r['version'] as number);
      });
      if (rows.length < BATCH) break;
    }
  }
}

async function pull(): Promise<number> {
  let total = 0;
  for (;;) {
    const after = Number(setting(CURSOR_KEY) ?? 0);
    const res = await request<{ rows: { entity: string; data: Record<string, unknown> }[]; cursor: number; hasMore: boolean }>(
      'GET',
      `/sync/pull?after=${after}&limit=500`,
    );
    const r = applyPulled(res.rows);
    status.conflicts += r.conflicts;
    total += r.written;
    setSetting(CURSOR_KEY, String(res.cursor));
    if (!res.hasMore) return total;
  }
}

/** Thông tin cửa hàng (tên, SĐT, tài khoản ngân hàng…) dùng chung giữa các máy: gửi bản mới, kéo bản máy khác sửa. */
async function syncShopSettings(): Promise<void> {
  try {
    const mine = pendingShopSettings();
    if (mine) {
      await request('PUT', '/sync/shop-settings', mine);
      markShopSettingsSent(mine.updatedAt);
    }
    const remote = await request<{ data: ShopSettings | null; updatedAt: string | null }>('GET', '/sync/shop-settings');
    if (remote.data && remote.updatedAt) applyRemoteShopSettings(remote.data, remote.updatedAt);
  } catch (err) {
    if (httpStatus(err) === 404) return; // máy chủ cũ chưa có /sync/shop-settings
    throw err;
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
    await syncShopSettings();
    await downloadMissingImages();
    status.lastError = null;
    failures = 0;
    const now = new Date().toISOString();
    status.lastSyncAt = now;
    setSetting(LAST_KEY, now);
  } catch (err) {
    if ([402, 403].includes(httpStatus(err))) status.blocked = (err as Error).message;
    else {
      status.lastError = (err as Error).message;
      failures++;
    }
  } finally {
    status.running = false;
  }
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run().finally(() => schedule(nextSyncDelay(failures))), ms);
}

export function startSync(): void {
  status.lastSyncAt = setting(LAST_KEY);
  schedule(8_000);
}

/** Đồng bộ ngay (nút "Đồng bộ ngay", máy khác vừa đẩy dữ liệu qua realtime). */
export async function syncNow(): Promise<SyncStatus> {
  if (timer) clearTimeout(timer);
  failures = 0; // người dùng bấm "Đồng bộ ngay" → thử lại ngay, bỏ lùi
  await run();
  schedule(nextSyncDelay(failures));
  return getSyncStatus();
}

/** Máy khác vừa đẩy dữ liệu (realtime) → kéo về sớm; lệch 1–4 giây để các máy của shop không gọi cùng lúc. */
export function pokeSync(): void {
  schedule(1_000 + Math.round(Math.random() * 3_000));
}

export function getSyncStatus(): SyncStatus {
  return { ...status, pending: pendingCount(), merged: mergeCount(), recentMerges: recentMerges() };
}
