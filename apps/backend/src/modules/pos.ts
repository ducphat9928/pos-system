/**
 * API cho app POS desktop (không dùng JWT Admin):
 * - POST /pos/activate         mã kích hoạt + device_id → license token
 * - POST /pos/license/refresh  license token cũ → token mới (gói/hạn mới nhất), cập nhật last_seen
 */
import { Router } from 'express';
import { z } from 'zod';
import type { LicenseResponse } from '@pos/shared-types';
import { pool, withTenant } from '../db/pool.js';
import { HttpError, route } from '../http/errors.js';
import { activeInstallations, buildLicensePayload, ensureTrialSubscription, hashCode } from '../license/service.js';
import { signLicense, verifyLicense } from '../license/token.js';

export const posRouter = Router();

const deviceInfo = {
  deviceId: z.uuid('Mã máy không hợp lệ'),
  machineName: z.string().trim().max(100).optional(),
  appVersion: z.string().trim().max(30).optional(),
  os: z.string().trim().max(60).optional(),
};
const activateSchema = z.object({ code: z.string().trim().min(5).max(40), ...deviceInfo });
const refreshSchema = z.object(deviceInfo);

// Chống dò mã: tối đa 20 lần thử / 15 phút / địa chỉ IP (bộ nhớ trong — đủ cho 1 server).
const attempts = new Map<string, { count: number; until: number }>();
function checkRate(ip: string) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.until > now) {
    if (a.count >= 20) throw new HttpError(429, 'Thử mã quá nhiều lần, vui lòng đợi 15 phút');
    a.count++;
  } else attempts.set(ip, { count: 1, until: now + 15 * 60_000 });
}

async function respond(db: Parameters<typeof buildLicensePayload>[0], installationId: string): Promise<LicenseResponse> {
  const payload = await buildLicensePayload(db, installationId);
  const token = await signLicense(installationId, payload);
  const claims = await verifyLicense(token);
  return { token, claims };
}

posRouter.post(
  '/activate',
  route(async (req, res) => {
    checkRate(req.ip ?? 'unknown');
    const body = activateSchema.parse(req.body);
    const invalid = new HttpError(400, 'Mã kích hoạt không đúng hoặc đã hết hạn');

    // Bước 1: tìm shop của mã (bảng activation_codes không bật RLS).
    const found = await pool.query<{ tenant_id: string }>('SELECT tenant_id FROM activation_codes WHERE code_hash = $1', [hashCode(body.code)]);
    const tenantId = found.rows[0]?.tenant_id;
    if (!tenantId) throw invalid;

    // Bước 2: mọi thay đổi trong ngữ cảnh shop đó (RLS áp cho pos_installations).
    const result = await withTenant(tenantId, async (db) => {
      // Khoá dòng mã để hai máy không dùng chung một mã cùng lúc.
      const c = await db.query<{ id: string; expires_at: Date; used_at: Date | null; revoked_at: Date | null }>(
        'SELECT id, expires_at, used_at, revoked_at FROM activation_codes WHERE code_hash = $1 FOR UPDATE',
        [hashCode(body.code)],
      );
      const code = c.rows[0];
      if (!code || code.used_at || code.revoked_at || code.expires_at.getTime() < Date.now()) throw invalid;

      const t = await db.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [tenantId]);
      if (t.rows[0]?.status === 'cancelled') throw new HttpError(403, 'Cửa hàng đã ngừng sử dụng dịch vụ');

      await ensureTrialSubscription(db, tenantId);

      const existing = await db.query<{ id: string }>('SELECT id FROM pos_installations WHERE tenant_id = $1 AND device_id = $2', [
        tenantId,
        body.deviceId,
      ]);
      let installationId = existing.rows[0]?.id;
      if (!installationId) {
        const lim = await db.query<{ max: number }>(
          `SELECT (p.limits->>'maxPosDevices')::int AS max FROM subscriptions s JOIN plans p ON p.id = s.plan_id
           WHERE s.tenant_id = $1 AND s.status <> 'cancelled'`,
          [tenantId],
        );
        const max = lim.rows[0]?.max ?? 1;
        if ((await activeInstallations(db, tenantId)) >= max) {
          throw new HttpError(409, `Gói hiện tại cho tối đa ${max} máy POS. Thu hồi máy cũ trên Admin hoặc nâng cấp gói.`);
        }
        const ins = await db.query<{ id: string }>(
          `INSERT INTO pos_installations (tenant_id, device_id, machine_name, app_version, os, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
          [tenantId, body.deviceId, body.machineName ?? null, body.appVersion ?? null, body.os ?? null],
        );
        installationId = ins.rows[0]!.id;
      } else {
        // Kích hoạt lại đúng máy cũ (cài lại Windows, máy từng bị thu hồi…) — không tính thêm suất.
        await db.query(
          `UPDATE pos_installations SET revoked_at = NULL, activated_at = now(), last_seen_at = now(),
             machine_name = COALESCE($2, machine_name), app_version = COALESCE($3, app_version), os = COALESCE($4, os)
           WHERE id = $1`,
          [installationId, body.machineName ?? null, body.appVersion ?? null, body.os ?? null],
        );
      }

      await db.query('UPDATE activation_codes SET used_at = now(), used_by_installation = $2 WHERE id = $1', [code.id, installationId]);
      await db.query("INSERT INTO audit_logs (action, entity, entity_id, data) VALUES ('pos.activate', 'pos_installation', $1, $2)", [
        installationId,
        JSON.stringify({ deviceId: body.deviceId, machineName: body.machineName }),
      ]);
      return respond(db, installationId);
    });
    res.json(result);
  }),
);

posRouter.post(
  '/license/refresh',
  route(async (req, res) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const body = refreshSchema.parse(req.body);
    let claims;
    try {
      claims = await verifyLicense(token);
    } catch {
      throw new HttpError(401, 'License không hợp lệ');
    }
    // Token gắn với một máy: chép sang máy khác không làm mới được.
    if (claims.deviceId !== body.deviceId) throw new HttpError(401, 'License không thuộc máy này');

    const result = await withTenant(claims.tenant.id, async (db) => {
      const r = await db.query<{ revoked_at: Date | null }>('SELECT revoked_at FROM pos_installations WHERE id = $1', [claims.sub]);
      const ins = r.rows[0];
      if (!ins || ins.revoked_at) throw new HttpError(403, 'Máy này đã bị thu hồi quyền sử dụng. Liên hệ nhà cung cấp để kích hoạt lại.');
      await db.query('UPDATE pos_installations SET last_seen_at = now(), app_version = COALESCE($2, app_version), os = COALESCE($3, os) WHERE id = $1', [
        claims.sub,
        body.appVersion ?? null,
        body.os ?? null,
      ]);
      return respond(db, claims.sub);
    });
    res.json(result);
  }),
);
