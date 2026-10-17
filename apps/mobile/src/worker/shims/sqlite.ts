/**
 * node:sqlite (DatabaseSync) chạy trên sqlite-wasm + OPFS ("opfs-sahpool": không cần COOP/COEP, chạy trong Worker).
 * Chỉ cài phần desktop dùng: exec, prepare().get/all/run, close — tham số theo vị trí.
 * Gọi initSqlite() một lần trước khi mở database.
 */
import sqlite3InitModule, { type Database, type SAHPoolUtil, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';

export type SQLInputValue = null | number | bigint | string | Uint8Array;
type Row = Record<string, SQLInputValue>;

let sqlite3: Sqlite3Static | null = null;
let pool: SAHPoolUtil | null = null;

const LOCK_WAIT_MS = 8_000;

/**
 * Giữ khoá "pos-db" suốt đời Worker. SAH pool chỉ cho MỘT kết nối; nếu mở khi tab khác đang giữ file,
 * sqlite-wasm coi là cài lỗi và gọi removeVfs() — xoá cả thư mục dữ liệu nếu đúng lúc tab kia vừa nhả.
 * Chờ khoá trước (tải lại trang: tab cũ nhả khoá khi Worker tắt) để không bao giờ đi vào nhánh đó.
 */
function acquireDbLock(): Promise<void> {
  if (!navigator.locks) return Promise.resolve();
  return new Promise((resolve, reject) => {
    navigator.locks
      .request('pos-db', { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, () => {
        resolve();
        return new Promise<never>(() => undefined); // không bao giờ nhả — Worker tắt thì trình duyệt tự nhả
      })
      .catch(() => reject(new Error('App đang mở ở tab hoặc cửa sổ khác. Đóng bớt rồi tải lại trang.')));
  });
}

export async function initSqlite(): Promise<void> {
  if (pool) return;
  await acquireDbLock();
  sqlite3 = await sqlite3InitModule();
  try {
    pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'pos-pool', initialCapacity: 6 });
    // Mỗi cửa hàng một file (+ journal) và sổ shops.sqlite3 — chừa sẵn chỗ cho file của cửa hàng sắp chuyển sang
    await pool.reserveMinimumCapacity(Math.max(12, Number(pool.getFileCount()) + 6));
  } catch (err) {
    throw new Error(`Không mở được bộ nhớ của app (${(err as Error).message}). Tải lại trang; nếu vẫn lỗi, khởi động lại trình duyệt.`);
  }
}

/** Xuất nguyên file database (sao lưu / gửi hỗ trợ). */
export function exportDatabaseFile(path: string): Uint8Array {
  if (!pool) throw new Error('SQLite chưa khởi tạo');
  return pool.exportFile(path);
}

const toBind = (params: unknown[]): SQLInputValue[] | undefined =>
  params.length ? params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : (v as SQLInputValue))) : undefined;

class StatementSync {
  constructor(
    private readonly db: Database,
    private readonly sql: string,
  ) {}

  all(...params: unknown[]): Row[] {
    return this.db.exec({ sql: this.sql, bind: toBind(params), rowMode: 'object', returnValue: 'resultRows' }) as Row[];
  }

  get(...params: unknown[]): Row | undefined {
    const stmt = this.db.prepare(this.sql);
    try {
      const bind = toBind(params);
      if (bind) stmt.bind(bind);
      return stmt.step() ? (stmt.get({}) as Row) : undefined;
    } finally {
      stmt.finalize();
    }
  }

  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    this.db.exec({ sql: this.sql, bind: toBind(params) });
    return { changes: Number(this.db.changes()), lastInsertRowid: sqlite3!.capi.sqlite3_last_insert_rowid(this.db) };
  }
}

export class DatabaseSync {
  private readonly db: Database;

  constructor(path: string) {
    if (!pool) throw new Error('SQLite chưa khởi tạo');
    this.db = new pool.OpfsSAHPoolDb(path);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): StatementSync {
    return new StatementSync(this.db, sql);
  }

  close(): void {
    this.db.close();
  }
}
