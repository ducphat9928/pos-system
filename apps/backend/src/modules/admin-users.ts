/**
 * Tài khoản Admin / kỹ thuật viên (bước G+).
 * - GET  /admin/users                        danh sách (chỉ super_admin)
 * - POST /admin/users                        tạo tài khoản, trả mật khẩu tạm (hiện 1 lần)
 * - POST /admin/users/:id/reset-password     cấp lại mật khẩu tạm
 * - POST /admin/users/:id/active             khoá / mở khoá (không tự khoá chính mình)
 * - POST /admin/auth/password                ai đã đăng nhập cũng đổi được mật khẩu của mình (admin-auth.ts)
 * Kỹ thuật viên (technician) chỉ dùng được API thiết bị — các router khác yêu cầu super_admin.
 */
import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, tempPassword } from '../auth/password.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { audit } from './audit.js';

export const adminUsersRouter = Router();
adminUsersRouter.use(requireAdmin('super_admin'));

adminUsersRouter.get(
  '/users',
  route(async (_req, res) => {
    const r = await withAdmin((db) =>
      db.query(
        `SELECT id, email, name, role, is_active AS "isActive", last_login_at AS "lastLoginAt", created_at AS "createdAt"
         FROM admin_users ORDER BY role = 'technician', created_at`,
      ),
    );
    res.json(r.rows);
  }),
);

adminUsersRouter.post(
  '/users',
  route(async (req, res) => {
    const b = z
      .object({
        email: z.email('Email không hợp lệ'),
        name: z.string().trim().min(1, 'Nhập tên').max(120),
        role: z.enum(['super_admin', 'technician']).default('technician'),
      })
      .parse(req.body);
    const password = tempPassword();
    const out = await withAdmin(async (db) => {
      const dup = await db.query('SELECT 1 FROM admin_users WHERE lower(email) = lower($1)', [b.email]);
      if (dup.rowCount) throw new HttpError(409, 'Email đã có tài khoản');
      const r = await db.query<{ id: string }>('INSERT INTO admin_users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id', [
        b.email.toLowerCase(),
        b.name,
        await hashPassword(password),
        b.role,
      ]);
      await audit(db, req.admin!.sub, 'admin_user.create', 'admin_user', r.rows[0]!.id, { email: b.email, role: b.role });
      return { id: r.rows[0]!.id, email: b.email.toLowerCase(), password };
    });
    res.status(201).json(out);
  }),
);

adminUsersRouter.post(
  '/users/:id/reset-password',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const password = tempPassword();
    await withAdmin(async (db) => {
      const r = await db.query('UPDATE admin_users SET password_hash = $2 WHERE id = $1', [id, await hashPassword(password)]);
      if (!r.rowCount) throw notFound('Không tìm thấy tài khoản');
      await audit(db, req.admin!.sub, 'admin_user.reset_password', 'admin_user', id);
    });
    res.json({ password });
  }),
);

adminUsersRouter.post(
  '/users/:id/active',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    if (id === req.admin!.sub && !active) throw new HttpError(409, 'Không tự khoá tài khoản đang đăng nhập');
    await withAdmin(async (db) => {
      const r = await db.query('UPDATE admin_users SET is_active = $2 WHERE id = $1', [id, active]);
      if (!r.rowCount) throw notFound('Không tìm thấy tài khoản');
      await audit(db, req.admin!.sub, active ? 'admin_user.activate' : 'admin_user.deactivate', 'admin_user', id);
    });
    res.json({ ok: true });
  }),
);
