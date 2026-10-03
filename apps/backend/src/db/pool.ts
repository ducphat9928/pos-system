import pg from 'pg';
import { config } from '../config.js';

// BIGINT (tiền VND, COUNT) mặc định trả về chuỗi; tiền VND luôn < 2^53 nên đổi sang number an toàn.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`Số nguyên vượt giới hạn an toàn: ${v}`);
  return n;
});

/** Kết nối của backend khi chạy: role `pos_app` (không phải superuser → RLS có hiệu lực). */
export const pool = new pg.Pool({
  host: config.PG_HOST,
  port: config.PG_PORT,
  database: config.PG_DATABASE,
  user: config.APP_DB_USER,
  password: config.APP_DB_PASSWORD,
  max: 10,
});

/** Kết nối quản trị: chỉ dùng cho setup/migrate/seed, không dùng trong request. */
export function superuserClient(database = config.PG_DATABASE): pg.Client {
  return new pg.Client({
    host: config.PG_HOST,
    port: config.PG_PORT,
    database,
    user: config.PG_SUPERUSER,
    password: config.PG_SUPERUSER_PASSWORD,
  });
}

export type Db = pg.PoolClient;

async function inTransaction<T>(setup: (c: Db) => Promise<void>, fn: (c: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await setup(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Chạy truy vấn trong phạm vi MỘT cửa hàng. Row-Level Security tự lọc mọi bảng có tenant_id,
 * kể cả khi lỡ quên WHERE tenant_id. tenantId phải lấy từ token, không lấy từ body request.
 */
export function withTenant<T>(tenantId: string, fn: (c: Db) => Promise<T>): Promise<T> {
  return inTransaction((c) => c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]).then(() => undefined), fn);
}

/** Chạy truy vấn với quyền Admin: thấy dữ liệu mọi cửa hàng. Chỉ dùng ở route /admin đã xác thực. */
export function withAdmin<T>(fn: (c: Db) => Promise<T>): Promise<T> {
  return inTransaction((c) => c.query("SELECT set_config('app.is_admin', 'on', true)").then(() => undefined), fn);
}
