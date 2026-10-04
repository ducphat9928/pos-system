/**
 * pnpm db:admin-password — đặt lại mật khẩu tài khoản Admin ADMIN_EMAIL = ADMIN_PASSWORD trong .env
 * (quên mật khẩu, hoặc mật khẩu trong database lệch với .env làm bộ test không đăng nhập được).
 * Đổi mật khẩu thường ngày: thanh bên Admin → "Đổi mật khẩu".
 */
import { hashPassword } from '../auth/password.js';
import { config } from '../config.js';
import { pool, withAdmin } from './pool.js';

if (config.ADMIN_PASSWORD.length < 10) throw new Error('ADMIN_PASSWORD trong .env phải ≥ 10 ký tự');
const hash = await hashPassword(config.ADMIN_PASSWORD);
const n = await withAdmin(
  async (db) => (await db.query('UPDATE admin_users SET password_hash = $2, is_active = true WHERE lower(email) = lower($1)', [config.ADMIN_EMAIL, hash])).rowCount,
);
console.log(n ? `✓ Đã đặt lại mật khẩu ${config.ADMIN_EMAIL} theo ADMIN_PASSWORD trong .env` : `✗ Không có tài khoản ${config.ADMIN_EMAIL} — chạy pnpm db:seed`);
await pool.end();
