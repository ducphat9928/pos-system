/**
 * Migration dạng file SQL trong apps/backend/migrations, chạy theo thứ tự tên file.
 * Chỉ THÊM file mới, không sửa file đã chạy (giống quy ước migration desktop).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { superuserClient } from './pool.js';

const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));

export async function runMigrations(): Promise<void> {
  const client = superuserClient();
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      if (done.has(file)) continue;
      // Biến :app_user trong file SQL = role backend (cấp quyền bảng cho pos_app).
      const sql = readFileSync(dir + file, 'utf8').replaceAll(':app_user', config.APP_DB_USER);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ Migration ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} lỗi: ${(err as Error).message}`);
      }
    }
    console.log('✓ Database đã ở phiên bản mới nhất');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runMigrations().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
