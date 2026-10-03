/**
 * Admin: kỳ nghỉ (lùi mốc khoá) và mã mở khoá khẩn cấp 72 giờ.
 */
import { Router } from 'express';
import { z } from 'zod';
import { archiveTenant, cloudDataSummary, restoreTenant } from '../billing/archive.js';
import { updateTenantStatuses } from '../billing/expiration.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { signUnlock } from '../license/token.js';
import { audit } from './audit.js';

export const expirationRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
expirationRouter.use(requireAdmin('super_admin'));

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD');

expirationRouter.get(
  '/holidays',
  route(async (_req, res) => {
    const rows = await withAdmin(
      async (db) =>
        (
          await db.query(
            `SELECT id, name, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn"
             FROM holiday_windows ORDER BY starts_on DESC LIMIT 100`,
          )
        ).rows,
    );
    res.json(rows);
  }),
);

expirationRouter.post(
  '/holidays',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const b = z
      .object({ name: z.string().trim().min(1).max(100), startsOn: isoDate, endsOn: isoDate })
      .refine((v) => v.endsOn >= v.startsOn, { message: 'Ngày kết thúc phải sau ngày bắt đầu', path: ['endsOn'] })
      .parse(req.body);
    const row = await withAdmin(async (db) => {
      const r = await db.query<{ id: string }>('INSERT INTO holiday_windows (name, starts_on, ends_on, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [
        b.name,
        b.startsOn,
        b.endsOn,
        req.admin!.sub,
      ]);
      await audit(db, req.admin!.sub, 'holiday.create', 'holiday', r.rows[0]!.id, b);
      await updateTenantStatuses(db); // áp ngay, không chờ job
      return { id: r.rows[0]!.id, ...b };
    });
    res.status(201).json(row);
  }),
);

expirationRouter.delete(
  '/holidays/:id',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    await withAdmin(async (db) => {
      const r = await db.query('DELETE FROM holiday_windows WHERE id = $1', [req.params['id']]);
      if (!r.rowCount) throw notFound('Không tìm thấy kỳ nghỉ');
      await audit(db, req.admin!.sub, 'holiday.delete', 'holiday', String(req.params['id']));
      await updateTenantStatuses(db);
    });
    res.json({ ok: true });
  }),
);

/** Cấp mã mở khoá khẩn cấp 72 giờ cho shop (gửi qua Zalo, shop dán vào app). */
expirationRouter.post(
  '/tenants/:id/emergency-unlock',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const out = await withAdmin(async (db) => {
      const t = await db.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [req.params['id']]);
      if (!t.rows[0]) throw notFound('Không tìm thấy cửa hàng');
      if (t.rows[0].status === 'cancelled') throw new HttpError(409, 'Cửa hàng đã ngừng dịch vụ');
      const unlock = await signUnlock(String(req.params['id']));
      await audit(db, req.admin!.sub, 'tenant.emergency_unlock', 'tenant', String(req.params['id']), { expiresAt: unlock.expiresAt });
      return unlock;
    });
    res.status(201).json(out);
  }),
);

// ---------- Dữ liệu cloud & lưu trữ lạnh ----------

const tenantParam = (raw: unknown) => z.uuid('Mã cửa hàng không hợp lệ').parse(raw);

expirationRouter.get(
  '/tenants/:id/cloud-data',
  route(async (req, res) => {
    const id = tenantParam(req.params['id']);
    res.json(await withAdmin((db) => cloudDataSummary(db, id)));
  }),
);

/** Lưu trữ tay (vd shop xin nghỉ hẳn) — bình thường job tự làm khi shop sang `archived`. */
expirationRouter.post(
  '/tenants/:id/cloud-archive',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = tenantParam(req.params['id']);
    const out = await withAdmin(async (db) => {
      const r = await archiveTenant(db, id);
      if (!r) throw new HttpError(409, 'Shop không có dữ liệu cloud để lưu trữ');
      await audit(db, req.admin!.sub, 'tenant.cloud_archive_manual', 'tenant', id, r);
      return r;
    });
    res.json(out);
  }),
);

expirationRouter.post(
  '/tenants/:id/cloud-restore',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = tenantParam(req.params['id']);
    const rows = await withAdmin(async (db) => {
      const n = await restoreTenant(db, id);
      await audit(db, req.admin!.sub, 'tenant.cloud_restore_manual', 'tenant', id, { rows: n });
      return n;
    });
    res.json({ rows });
  }),
);
