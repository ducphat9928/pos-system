import { Router } from 'express';
import { z } from 'zod';
import { signAdminToken } from '../auth/jwt.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, route } from '../http/errors.js';

export const adminAuthRouter = Router();

const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(200) });

// Chống dò mật khẩu đơn giản: tối đa 10 lần sai / 15 phút / email (bộ nhớ trong — đủ cho 1 server).
const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILS = 10;
const WINDOW_MS = 15 * 60_000;

adminAuthRouter.post(
  '/login',
  route(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const key = email.toLowerCase();
    const f = failures.get(key);
    if (f && f.count >= MAX_FAILS && f.until > Date.now()) throw new HttpError(429, 'Sai mật khẩu quá nhiều lần, thử lại sau 15 phút');

    const user = await withAdmin(async (db) => {
      const r = await db.query<{ id: string; email: string; name: string; role: 'super_admin' | 'technician'; password_hash: string; is_active: boolean }>(
        'SELECT id, email, name, role, password_hash, is_active FROM admin_users WHERE lower(email) = $1',
        [key],
      );
      return r.rows[0];
    });

    if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
      const cur = f && f.until > Date.now() ? f.count : 0;
      failures.set(key, { count: cur + 1, until: Date.now() + WINDOW_MS });
      throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
    }
    failures.delete(key);
    await withAdmin((db) => db.query('UPDATE admin_users SET last_login_at = now() WHERE id = $1', [user.id]));
    const token = await signAdminToken({ sub: user.id, role: user.role, email: user.email });
    res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  }),
);

adminAuthRouter.get(
  '/me',
  requireAdmin(),
  route(async (req, res) => {
    const user = await withAdmin(async (db) => {
      const r = await db.query('SELECT id, email, name, role, last_login_at FROM admin_users WHERE id = $1 AND is_active', [req.admin!.sub]);
      return r.rows[0];
    });
    if (!user) throw new HttpError(401, 'Tài khoản không còn hoạt động');
    res.json(user);
  }),
);

adminAuthRouter.post(
  '/password',
  requireAdmin(),
  route(async (req, res) => {
    const b = z
      .object({ current: z.string().min(1).max(200), next: z.string().min(10, 'Mật khẩu mới tối thiểu 10 ký tự').max(200) })
      .parse(req.body);
    await withAdmin(async (db) => {
      const r = await db.query<{ password_hash: string }>('SELECT password_hash FROM admin_users WHERE id = $1 AND is_active', [req.admin!.sub]);
      if (!r.rows[0] || !(await verifyPassword(b.current, r.rows[0].password_hash))) throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
      await db.query('UPDATE admin_users SET password_hash = $2 WHERE id = $1', [req.admin!.sub, await hashPassword(b.next)]);
    });
    res.json({ ok: true });
  }),
);
