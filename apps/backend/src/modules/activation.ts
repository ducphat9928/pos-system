/**
 * Admin: cấp mã kích hoạt, xem / thu hồi máy POS của một shop.
 */
import { Router } from 'express';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { ACTIVATION_CODE_DAYS, generateActivationCode, hashCode } from '../license/service.js';
import { notifyTenant } from '../realtime/notify.js';
import { audit } from './audit.js';

export const activationRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
activationRouter.use(requireAdmin('super_admin'));

/** Cấp mã mới. Mã chỉ hiện MỘT lần trong response — DB chỉ giữ bản băm. */
activationRouter.post(
  '/tenants/:id/activation-codes',
  route(async (req, res) => {
    const out = await withAdmin(async (db) => {
      const t = await db.query<{ code: string; status: string }>('SELECT code, status FROM tenants WHERE id = $1', [req.params['id']]);
      const tenant = t.rows[0];
      if (!tenant) throw notFound('Không tìm thấy cửa hàng');
      if (tenant.status === 'cancelled') throw new HttpError(409, 'Cửa hàng đã ngừng dịch vụ — đổi trạng thái trước khi cấp mã');
      const code = generateActivationCode(tenant.code);
      const r = await db.query<{ id: string; expires_at: Date }>(
        `INSERT INTO activation_codes (tenant_id, code_hash, code_hint, created_by, expires_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id, expires_at`,
        [req.params['id'], hashCode(code), code.slice(-4), req.admin!.sub, ACTIVATION_CODE_DAYS],
      );
      await audit(db, req.admin!.sub, 'activation_code.create', 'tenant', String(req.params['id']), { hint: code.slice(-4) });
      return { id: r.rows[0]!.id, code, expiresAt: r.rows[0]!.expires_at };
    });
    res.status(201).json(out);
  }),
);

activationRouter.get(
  '/tenants/:id/activation-codes',
  route(async (req, res) => {
    const rows = await withAdmin(
      async (db) =>
        (
          await db.query(
            `SELECT c.id, c.code_hint AS "hint", c.created_at AS "createdAt", c.expires_at AS "expiresAt",
                    c.used_at AS "usedAt", c.revoked_at AS "revokedAt", i.machine_name AS "usedBy"
             FROM activation_codes c LEFT JOIN pos_installations i ON i.id = c.used_by_installation
             WHERE c.tenant_id = $1 ORDER BY c.created_at DESC LIMIT 20`,
            [req.params['id']],
          )
        ).rows,
    );
    res.json(rows);
  }),
);

activationRouter.post(
  '/activation-codes/:id/revoke',
  route(async (req, res) => {
    await withAdmin(async (db) => {
      const r = await db.query('UPDATE activation_codes SET revoked_at = now() WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL RETURNING tenant_id', [
        req.params['id'],
      ]);
      if (!r.rowCount) throw new HttpError(409, 'Mã đã được dùng hoặc đã huỷ');
      await audit(db, req.admin!.sub, 'activation_code.revoke', 'activation_code', String(req.params['id']));
    });
    res.json({ ok: true });
  }),
);

activationRouter.get(
  '/tenants/:id/installations',
  route(async (req, res) => {
    const rows = await withAdmin(
      async (db) =>
        (
          await db.query(
            `SELECT id, device_id AS "deviceId", terminal_no AS "terminalNo", machine_name AS "machineName", app_version AS "appVersion", os,
                    activated_at AS "activatedAt", last_seen_at AS "lastSeenAt", revoked_at AS "revokedAt"
             FROM pos_installations WHERE tenant_id = $1 ORDER BY revoked_at NULLS FIRST, activated_at DESC`,
            [req.params['id']],
          )
        ).rows,
    );
    res.json(rows);
  }),
);

/** Thu hồi máy (mất máy, đổi máy): máy đó không làm mới được license nữa, giải phóng một suất. */
activationRouter.post(
  '/installations/:id/revoke',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    await withAdmin(async (db) => {
      const r = await db.query<{ tenant_id: string }>(
        'UPDATE pos_installations SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING tenant_id',
        [req.params['id']],
      );
      if (!r.rowCount) throw new HttpError(409, 'Máy không tồn tại hoặc đã thu hồi');
      await notifyTenant(db, r.rows[0]!.tenant_id, 'license'); // máy bị thu hồi làm mới license → nhận 403 ngay
      await audit(db, req.admin!.sub, 'pos_installation.revoke', 'pos_installation', String(req.params['id']));
    });
    res.json({ ok: true });
  }),
);
