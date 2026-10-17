import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { ID, ISODateString, SyncMeta } from '@pos/shared-types';
import { MIGRATIONS } from './migrations';

let db: DatabaseSync | null = null;
let deviceId: ID | null = null;

/** `seed`: chạy sau migrate, trước khi đọc mã máy — vd chép mã máy + license sang file của cửa hàng khác (shop-db.ts). */
export function openDatabase(path: string, seed?: (db: DatabaseSync) => void): DatabaseSync {
  closeDatabase();
  db = new DatabaseSync(path);
  // WAL: an toàn hơn khi mất điện giữa chừng, đọc không chặn ghi.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  seed?.(db);
  deviceId = loadOrCreateDeviceId(db);
  return db;
}

export function closeDatabase(): void {
  db?.close();
  db = null;
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Database chưa được mở');
  return db;
}

export function getDeviceId(): ID {
  if (!deviceId) throw new Error('Database chưa được mở');
  return deviceId;
}

function migrate(db: DatabaseSync): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`Database (v${current}) mới hơn ứng dụng (v${MIGRATIONS.length}). Hãy cập nhật ứng dụng.`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

function loadOrCreateDeviceId(db: DatabaseSync): ID {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'device_id'").get() as { value: string } | undefined;
  if (row) return row.value;
  const id = randomUUID();
  db.prepare("INSERT INTO settings (key, value) VALUES ('device_id', ?)").run(id);
  return id;
}

/** Chạy fn trong một transaction; lỗi → rollback toàn bộ. Không lồng nhau. */
let txDepth = 0;

/** Gọi lồng nhau (vd receiveTransfer → confirmPayment) dùng SAVEPOINT thay cho BEGIN thứ hai. */
export function transaction<T>(fn: () => T): T {
  const d = getDb();
  const sp = txDepth > 0 ? `sp${txDepth}` : null;
  d.exec(sp ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  txDepth++;
  try {
    const result = fn();
    d.exec(sp ? `RELEASE ${sp}` : 'COMMIT');
    return result;
  } catch (err) {
    d.exec(sp ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
    throw err;
  } finally {
    txDepth--;
  }
}

export function nowIso(): ISODateString {
  return new Date().toISOString();
}

/** SyncMeta cho bản ghi mới tạo trên máy này. */
export function newSyncMeta(): SyncMeta {
  const now = nowIso();
  return { id: randomUUID(), createdAt: now, updatedAt: now, deletedAt: null, version: 1, deviceId: getDeviceId() };
}

/** Các cột SyncMeta dạng snake_case dùng chung trong SELECT. */
export const SYNC_SELECT = 'id, created_at, updated_at, deleted_at, version, device_id';

export interface SyncRow {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
  device_id: string;
}

export function syncMetaFromRow(row: SyncRow): SyncMeta {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    version: row.version,
    deviceId: row.device_id,
  };
}
