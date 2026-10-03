/**
 * pnpm db:setup — tạo database + role pos_app (chạy lại nhiều lần vẫn an toàn), rồi chạy migration.
 * Dùng tài khoản PG_SUPERUSER trong .env.
 */
import { config } from '../config.js';
import { runMigrations } from './migrate.js';
import { superuserClient } from './pool.js';

async function main() {
  if (!config.PG_SUPERUSER_PASSWORD) {
    console.error('Chưa điền PG_SUPERUSER_PASSWORD trong apps/backend/.env');
    process.exit(1);
  }

  const admin = superuserClient('postgres');
  await admin.connect();
  try {
    const role = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [config.APP_DB_USER]);
    // Tên role/database đã được kiểm tra bằng regex trong config → an toàn để ghép vào câu lệnh.
    const pw = admin.escapeLiteral(config.APP_DB_PASSWORD);
    if (role.rowCount === 0) {
      await admin.query(`CREATE ROLE ${config.APP_DB_USER} LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
      console.log(`✓ Tạo role ${config.APP_DB_USER}`);
    } else {
      await admin.query(`ALTER ROLE ${config.APP_DB_USER} LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS`);
      console.log(`✓ Role ${config.APP_DB_USER} đã có — cập nhật mật khẩu theo .env`);
    }

    const db = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.PG_DATABASE]);
    if (db.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${config.PG_DATABASE} ENCODING 'UTF8' TEMPLATE template0`);
      console.log(`✓ Tạo database ${config.PG_DATABASE}`);
    } else {
      console.log(`✓ Database ${config.PG_DATABASE} đã có`);
    }
  } finally {
    await admin.end();
  }

  await runMigrations();
}

main().catch((err) => {
  console.error('db:setup thất bại:', err.message);
  process.exit(1);
});
