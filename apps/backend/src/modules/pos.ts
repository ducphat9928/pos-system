/**
 * API cho app POS desktop (không dùng JWT Admin):
 * - POST /pos/activate         mã kích hoạt + device_id → license token
 * - POST /pos/license/refresh  license token cũ → token mới (gói/hạn mới nhất), cập nhật last_seen
 * - GET  /pos/bank-events      tiền vào tài khoản bán hàng của shop (sau con trỏ ?after=) → tự xác nhận đơn + loa
 * - POST /pos/login            app mobile: email + mật khẩu chủ shop / thu ngân → tự kích hoạt máy, trả license + người dùng
 * - POST /pos/push-token       app Android: token Firebase của máy (null = bỏ) → máy chủ đánh thức máy đọc loa khi tiền vào
 * - POST /pos/bank-notify      app Android: nguyên văn thông báo app ngân hàng MB (shop chọn nguồn 'android_notify') → như webhook SePay
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { LicenseClaims, LicenseResponse } from '@pos/shared-types';
import { NOTIFY_PACKAGES, parseBankNotification } from '../bank/notify-parse.js';
import { pushBankVoice } from '../bank/push.js';
import { getShopWebhook, listPosBankEvents, recordShopBankEvent } from '../bank/shop.js';
import { billingBank, createSubscriptionInvoice, openSubscriptionInvoice, paymentInfo } from '../billing/service.js';
import { pool, withTenant, type Db } from '../db/pool.js';
import { HttpError, route } from '../http/errors.js';
import { assertCashierNetwork, rememberFirstNetwork } from '../license/network.js';
import { activeInstallations, buildLicensePayload, ensureTrialSubscription, hashCode } from '../license/service.js';
import { signLicense, verifyLicense } from '../license/token.js';
import { verifyPassword } from '../auth/password.js';
import { assertCashierWithinPlan } from './payroll.js';

export const posRouter = Router();

const deviceInfo = {
  deviceId: z.uuid('Mã máy không hợp lệ'),
  machineName: z.string().trim().max(100).optional(),
  appVersion: z.string().trim().max(30).optional(),
  os: z.string().trim().max(60).optional(),
};
const activateSchema = z.object({ code: z.string().trim().min(5).max(40), ...deviceInfo });
export const refreshSchema = z.object(deviceInfo);

// Chống dò mã: tối đa 20 lần nhập SAI / 15 phút / địa chỉ IP (bộ nhớ trong — đủ cho 1 server).
// Chỉ đếm lần sai: kỹ thuật viên cài nhiều máy cho nhiều shop cùng một mạng không bị chặn nhầm.
const failures = new Map<string, { count: number; until: number }>();
function checkRate(ip: string) {
  const a = failures.get(ip);
  if (a && a.until > Date.now() && a.count >= 20) throw new HttpError(429, 'Nhập sai mã quá nhiều lần, vui lòng đợi 15 phút');
}
function recordFailure(ip: string) {
  const now = Date.now();
  const a = failures.get(ip);
  if (a && a.until > now) a.count++;
  else failures.set(ip, { count: 1, until: now + 15 * 60_000 });
}

async function respond(db: Parameters<typeof buildLicensePayload>[0], installationId: string): Promise<LicenseResponse> {
  const payload = await buildLicensePayload(db, installationId);
  const token = await signLicense(installationId, payload);
  const claims = await verifyLicense(token);
  return { token, claims };
}

/**
 * Tạo máy POS mới (kiểm số máy của gói, cấp số máy 01–99) hoặc dùng lại đúng máy cũ (cùng deviceId).
 * Dùng cho kích hoạt bằng mã (desktop) và đăng nhập (app mobile). Gọi trong withTenant.
 */
export async function activateInstallation(
  db: Db,
  tenantId: string,
  body: { deviceId: string; machineName?: string; appVersion?: string; os?: string },
  userId: string | null = null,
): Promise<string> {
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
    // Số máy tiếp theo của shop (khoá dòng shop để hai máy kích hoạt cùng lúc không trùng số).
    await db.query('SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE', [tenantId]);
    const next = await db.query<{ n: number }>('SELECT COALESCE(MAX(terminal_no), 0) + 1 AS n FROM pos_installations WHERE tenant_id = $1', [tenantId]);
    if (next.rows[0]!.n > 99) throw new HttpError(409, 'Shop đã dùng hết 99 số máy POS — liên hệ nhà cung cấp');
    const ins = await db.query<{ id: string }>(
      `INSERT INTO pos_installations (tenant_id, device_id, machine_name, app_version, os, last_seen_at, terminal_no)
       VALUES ($1, $2, $3, $4, $5, now(), $6) RETURNING id`,
      [tenantId, body.deviceId, body.machineName ?? null, body.appVersion ?? null, body.os ?? null, next.rows[0]!.n],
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
  if (userId) await db.query('UPDATE pos_installations SET last_user_id = $2 WHERE id = $1', [installationId, userId]);
  return installationId;
}

posRouter.post(
  '/activate',
  route(async (req, res) => {
    const ip = req.ip ?? 'unknown';
    checkRate(ip);
    const body = activateSchema.parse(req.body);
    const invalid = new HttpError(400, 'Mã kích hoạt không đúng hoặc đã hết hạn');

    // Bước 1: tìm shop của mã (bảng activation_codes không bật RLS).
    const found = await pool.query<{ tenant_id: string }>('SELECT tenant_id FROM activation_codes WHERE code_hash = $1', [hashCode(body.code)]);
    const tenantId = found.rows[0]?.tenant_id;
    if (!tenantId) {
      recordFailure(ip);
      throw invalid;
    }

    // Bước 2: mọi thay đổi trong ngữ cảnh shop đó (RLS áp cho pos_installations).
    const result = await withTenant(tenantId, async (db) => {
      // Khoá dòng mã để hai máy không dùng chung một mã cùng lúc.
      const c = await db.query<{ id: string; expires_at: Date; used_at: Date | null; revoked_at: Date | null }>(
        'SELECT id, expires_at, used_at, revoked_at FROM activation_codes WHERE code_hash = $1 FOR UPDATE',
        [hashCode(body.code)],
      );
      const code = c.rows[0];
      if (!code || code.used_at || code.revoked_at || code.expires_at.getTime() < Date.now()) {
        recordFailure(ip);
        throw invalid;
      }

      const installationId = await activateInstallation(db, tenantId, body);
      await rememberFirstNetwork(db, tenantId, req.ip);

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

const loginSchema = z.object({ email: z.email('Email không hợp lệ'), password: z.string().min(1).max(200), ...deviceInfo });
const loginFailures = new Map<string, { count: number; until: number }>();

export interface PosUser {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'cashier';
  mustChangePassword: boolean;
}

/**
 * Kích hoạt máy cho tài khoản shop đã xác thực (mật khẩu hoặc Zalo) → license + người dùng.
 * `ip`: IP công cộng của máy — thu ngân phải ở mạng của cửa hàng; chủ shop đăng nhập lần đầu thì lưu mạng này.
 */
export async function loginDevice(
  user: { id: string; tenant_id: string; name: string; email: string; role: 'owner' | 'cashier'; must_change_password: boolean },
  device: z.infer<typeof refreshSchema>,
  via: 'password' | 'zalo',
  ip: string | undefined,
): Promise<LicenseResponse & { user: PosUser }> {
  const out = await withTenant(user.tenant_id, async (db) => {
    if (user.role === 'cashier') {
      await assertCashierWithinPlan(db, user.tenant_id, user.id);
      await assertCashierNetwork(db, user.tenant_id, ip);
    }
    const installationId = await activateInstallation(db, user.tenant_id, device, user.id);
    if (user.role === 'owner') await rememberFirstNetwork(db, user.tenant_id, ip);
    await db.query("INSERT INTO audit_logs (action, entity, entity_id, data) VALUES ('pos.login', 'pos_installation', $1, $2)", [
      installationId,
      JSON.stringify({ userId: user.id, deviceId: device.deviceId, via }),
    ]);
    return respond(db, installationId);
  });
  await pool.query('UPDATE tenant_users SET last_login_at = now() WHERE id = $1', [user.id]);
  return { ...out, user: { id: user.id, name: user.name, email: user.email, role: user.role, mustChangePassword: user.must_change_password } };
}

posRouter.post(
  '/login',
  route(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const key = body.email.toLowerCase();
    const f = loginFailures.get(key);
    if (f && f.count >= 10 && f.until > Date.now()) throw new HttpError(429, 'Sai mật khẩu quá nhiều lần, thử lại sau 15 phút');
    // tenant_users không bật RLS: tra theo email trước khi biết shop
    const r = await pool.query<{ id: string; tenant_id: string; name: string; email: string; role: 'owner' | 'cashier'; password_hash: string; is_active: boolean; must_change_password: boolean }>(
      'SELECT id, tenant_id, name, email, role, password_hash, is_active, must_change_password FROM tenant_users WHERE lower(email) = $1',
      [key],
    );
    const u = r.rows[0];
    if (!u || !u.is_active || !(await verifyPassword(body.password, u.password_hash))) {
      const cur = f && f.until > Date.now() ? f.count : 0;
      loginFailures.set(key, { count: cur + 1, until: Date.now() + 15 * 60_000 });
      throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
    }
    loginFailures.delete(key);
    const { email: _e, password: _p, ...device } = body;
    res.json(await loginDevice(u, device, 'password', req.ip));
  }),
);

/**
 * Xác thực request từ máy POS bằng license token + header x-device-id.
 * Máy bị thu hồi → 403. Trả về claims đã kiểm chữ ký.
 */
async function posAuth(req: Request): Promise<LicenseClaims> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return authPos(token, req.headers['x-device-id']);
}

/** Xác thực máy POS bằng license (dùng chung cho HTTP và WebSocket /pos/stream). */
export async function authPos(token: string, deviceId: unknown): Promise<LicenseClaims> {
  let claims: LicenseClaims;
  try {
    claims = await verifyLicense(token);
  } catch {
    throw new HttpError(401, 'License không hợp lệ');
  }
  if (claims.deviceId !== deviceId) throw new HttpError(401, 'License không thuộc máy này');
  const revoked = await withTenant(claims.tenant.id, async (db) => {
    const r = await db.query<{ revoked_at: Date | null }>('SELECT revoked_at FROM pos_installations WHERE id = $1', [claims.sub]);
    return !r.rows[0] || r.rows[0].revoked_at !== null;
  });
  if (revoked) throw new HttpError(403, 'Máy này đã bị thu hồi quyền sử dụng');
  return claims;
}

async function openInvoices(db: Db, tenantId: string) {
  const r = await db.query<{ id: string; code: string; total: number; paid_amount: number; status: string; due_date: Date; note: string | null }>(
    "SELECT id, code, total, paid_amount, status, due_date, note FROM invoices WHERE tenant_id = $1 AND status = 'open' ORDER BY created_at",
    [tenantId],
  );
  const out = [];
  for (const inv of r.rows) {
    const items = await db.query<{ description: string; amount: number }>('SELECT description, amount FROM invoice_items WHERE invoice_id = $1', [inv.id]);
    out.push({
      id: inv.id,
      code: inv.code,
      total: inv.total,
      paidAmount: inv.paid_amount,
      dueDate: inv.due_date,
      note: inv.note,
      items: items.rows,
      payment: paymentInfo(inv),
    });
  }
  return out;
}

/** Thông tin thanh toán cước cho màn "Gia hạn" trên desktop. */
posRouter.get(
  '/billing',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const out = await withTenant(claims.tenant.id, async (db) => {
      const plans = await db.query(
        `SELECT code, name, vertical, price_monthly AS "priceMonthly", price_semiannual AS "priceSemiannual", price_yearly AS "priceYearly"
         FROM plans WHERE is_public ORDER BY vertical, sort_order`,
      );
      return { bankConfigured: billingBank() !== null, invoices: await openInvoices(db, claims.tenant.id), plans: plans.rows };
    });
    res.json(out);
  }),
);

/** Khách tự bấm "Gia hạn" trên app: tạo (hoặc dùng lại) hoá đơn gói đang mở. */
posRouter.post(
  '/billing/renew',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const body = z
      .object({ planCode: z.string().max(32).optional(), billingCycle: z.enum(['monthly', 'semiannual', 'yearly']).optional() })
      .parse(req.body ?? {});
    const out = await withTenant(claims.tenant.id, async (db) => {
      // Đã có hoá đơn gói đang mở (Admin tạo sẵn / job gia hạn) → trả luôn, không bắt chọn lại.
      if (!body.planCode && (await openSubscriptionInvoice(db, claims.tenant.id))) {
        return { bankConfigured: billingBank() !== null, invoices: await openInvoices(db, claims.tenant.id) };
      }
      const planCode = body.planCode ?? (claims.plan && !claims.plan.isTrial ? claims.plan.code : undefined);
      if (!planCode) throw new HttpError(400, 'Chọn gói cước muốn đăng ký');
      const plan = await db.query<{ id: string }>('SELECT id FROM plans WHERE code = $1 AND is_public', [planCode]);
      if (!plan.rows[0]) throw new HttpError(404, 'Không tìm thấy gói cước');
      const cycle = body.billingCycle ?? claims.plan?.billingCycle ?? 'monthly';
      await createSubscriptionInvoice(db, { tenantId: claims.tenant.id, planId: plan.rows[0].id, cycle, source: 'pos' });
      return { bankConfigured: billingBank() !== null, invoices: await openInvoices(db, claims.tenant.id) };
    });
    res.json(out);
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

posRouter.post(
  '/push-token',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const { token } = z.object({ token: z.string().trim().min(20).max(4096).nullable() }).parse(req.body ?? {});
    await withTenant(claims.tenant.id, async (db) => {
      // Cài lại app trên cùng máy → token cũ có thể còn ở bản cài trước: chỉ giữ ở máy này
      if (token) await db.query('UPDATE pos_installations SET push_token = NULL, push_token_at = NULL WHERE push_token = $1 AND id <> $2', [token, claims.sub]);
      await db.query('UPDATE pos_installations SET push_token = $2, push_token_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END WHERE id = $1', [
        claims.sub,
        token,
      ]);
    });
    res.json({ ok: true });
  }),
);

posRouter.get(
  '/bank-events',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const q = z
      .object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(100).default(50) })
      .parse(req.query);
    const out = await withTenant(claims.tenant.id, async (db) => {
      // Gói hiện tại (DB, không tin license cũ) phải có bankWebhook — gói Bình dân xác nhận đơn chuyển khoản bằng tay.
      if (!(await bankAllowed(db, claims.tenant.id))) return { configured: false, allowed: false, events: [] };
      return {
        configured: (await getShopWebhook(db, claims.tenant.id)).configured,
        allowed: true,
        events: await listPosBankEvents(db, claims.tenant.id, q.after, q.limit),
      };
    });
    res.json(out);
  }),
);

/** Gói hiện tại (DB, không tin license cũ) có tự xác nhận đơn chuyển khoản. */
async function bankAllowed(db: Db, tenantId: string): Promise<boolean> {
  const f = await db.query<{ allowed: boolean | null }>(
    `SELECT (p.features->>'bankWebhook')::boolean AS allowed FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.tenant_id = $1 AND s.status <> 'cancelled'`,
    [tenantId],
  );
  return f.rows[0]?.allowed === true;
}

posRouter.post(
  '/bank-notify',
  route(async (req, res) => {
    const claims = await posAuth(req);
    const b = z
      .object({
        package: z.enum(NOTIFY_PACKAGES),
        title: z.string().max(500).default(''),
        text: z.string().min(1).max(4000),
        /** Lúc thông báo hiện trên máy (ms) */
        postedAt: z.number().int().positive(),
      })
      .parse(req.body ?? {});
    const ok = await withTenant(claims.tenant.id, async (db) => {
      const w = await getShopWebhook(db, claims.tenant.id);
      return w.provider === 'android_notify' && (await bankAllowed(db, claims.tenant.id));
    });
    // 409: máy ngừng gửi (shop dùng SePay / chưa bật / gói không có) — phần Java bỏ thông báo, không xếp hàng gửi lại
    if (!ok) throw new HttpError(409, 'Cửa hàng chưa chọn nhận tiền qua thông báo trên máy Android');
    const p = parseBankNotification(b.title, b.text);
    if (!p) {
      res.json({ result: 'ignored' });
      return;
    }
    // Giờ trên máy có thể lệch — không nhận giờ tương lai
    const at = new Date(Math.min(b.postedAt, Date.now()));
    const result = await recordShopBankEvent(
      claims.tenant.id,
      { provider: 'android_mb', txnId: p.txnId, direction: 'in', amount: p.amount, description: p.description, accountNumber: p.accountNumber, transactedAt: at },
      { ...b, deviceId: claims.deviceId },
    );
    res.json({ result: result.status, amount: p.amount });
    if (result.status === 'recorded') void pushBankVoice(result.tenantId, p.amount, result.orderCode);
  }),
);
