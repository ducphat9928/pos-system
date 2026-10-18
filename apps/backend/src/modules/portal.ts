/**
 * Cổng chủ shop (bước H) — đăng nhập bằng tài khoản tenant_users, chỉ thấy dữ liệu shop mình (withTenant + lọc tenant_id).
 * - POST /portal/auth/login, GET /portal/me, POST /portal/password — thu ngân cũng đăng nhập được, nhưng chỉ dùng 2 đường này
 *   (trang Tải app, đổi mật khẩu); mọi đường khác chỉ chủ shop
 * - GET  /portal/overview     gói & hạn, hoá đơn chờ thanh toán (kèm VietQR), máy POS, thiết bị & bảo hành, đồng bộ
 * - GET  /portal/invoices     lịch sử hoá đơn
 * - GET  /portal/reports/sales?from=YYYY-MM-DD&to=YYYY-MM-DD   doanh thu từ dữ liệu máy POS đã đồng bộ (tối đa 366 ngày)
 * - GET  /portal/reports/day?date=YYYY-MM-DD                   một ngày: mặt hàng đã bán + danh sách đơn
 *
 * - GET/POST /portal/staff, POST /portal/staff/:id/reset-password, POST /portal/staff/:id/active
 *   chủ shop tạo / cấp lại mật khẩu / khoá tài khoản thu ngân (chỉ đăng nhập app bán hàng)
 * - GET/POST /portal/networks, DELETE /portal/networks/:id   mạng của cửa hàng (thu ngân chỉ đăng nhập ở các mạng này)
 * - GET /portal/cash-entries, POST /portal/cash-entries/:id/review   duyệt / từ chối phiếu thu chi thu ngân lập
 *
 * Admin: GET/POST /admin/tenants/:id/owners, POST /admin/owners/:id/reset-password, POST /admin/owners/:id/active
 */
import { randomBytes } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { optionalPhone } from '../http/validate.js';
import { signOwnerToken, verifyOwnerToken, type OwnerClaims } from '../auth/jwt.js';
import { hashPassword, tempPassword, verifyPassword } from '../auth/password.js';
import { paymentInfo } from '../billing/service.js';
import { pool, withAdmin, withTenant } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { audit } from './audit.js';
import { networkKey } from '../license/network.js';
import { notifyTenant } from '../realtime/notify.js';
import { assertStaffLimit } from './payroll.js';

export const portalRouter = Router();
export const ownerAdminRouter = Router();

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      owner?: OwnerClaims;
    }
  }
}

// ---------- Đăng nhập ----------

const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILS = 10;
const WINDOW_MS = 15 * 60_000;

portalRouter.post(
  '/auth/login',
  route(async (req, res) => {
    const { email, password } = z.object({ email: z.email('Email không hợp lệ'), password: z.string().min(1).max(200) }).parse(req.body);
    const key = email.toLowerCase();
    const f = failures.get(key);
    if (f && f.count >= MAX_FAILS && f.until > Date.now()) throw new HttpError(429, 'Sai mật khẩu quá nhiều lần, thử lại sau 15 phút');
    // tenant_users không bật RLS: tra theo email trước khi biết shop.
    const r = await pool.query<{ id: string; tenant_id: string; email: string; name: string; password_hash: string; is_active: boolean; must_change_password: boolean; role: string }>(
      'SELECT id, tenant_id, email, name, password_hash, is_active, must_change_password, role FROM tenant_users WHERE lower(email) = $1',
      [key],
    );
    const u = r.rows[0];
    if (!u || !u.is_active || !(await verifyPassword(password, u.password_hash))) {
      const cur = f && f.until > Date.now() ? f.count : 0;
      failures.set(key, { count: cur + 1, until: Date.now() + WINDOW_MS });
      throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
    }
    failures.delete(key);
    await pool.query('UPDATE tenant_users SET last_login_at = now() WHERE id = $1', [u.id]);
    const token = await signOwnerToken({ sub: u.id, tenantId: u.tenant_id, email: u.email });
    res.json({ token, user: { id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: u.must_change_password } });
  }),
);

/** Chủ shop hoặc thu ngân đang đăng nhập cổng; `ownerOnly` chặn thu ngân (không xem doanh thu, nhân viên, hoá đơn cước…). */
async function requirePortalUser(req: Request, next: NextFunction, ownerOnly: boolean) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Chưa đăng nhập'));
  try {
    req.owner = await verifyOwnerToken(token);
  } catch {
    return next(new HttpError(401, 'Phiên đăng nhập hết hạn hoặc không hợp lệ'));
  }
  // Tài khoản bị khoá sau khi đã cấp token → chặn ngay
  const r = await pool.query<{ is_active: boolean; role: string }>('SELECT is_active, role FROM tenant_users WHERE id = $1 AND tenant_id = $2', [
    req.owner.sub,
    req.owner.tenantId,
  ]);
  if (!r.rows[0]?.is_active) return next(new HttpError(401, 'Tài khoản đã bị khoá'));
  if (ownerOnly && r.rows[0].role !== 'owner') return next(new HttpError(403, 'Chỉ chủ shop xem được mục này'));
  next();
}

export const requireOwner = (req: Request, _res: Response, next: NextFunction) => requirePortalUser(req, next, true);

/** Đường thu ngân dùng được trên cổng. */
const SHOP_USER_PATHS = new Set(['/me', '/password']);

portalRouter.use((req, _res, next) =>
  req.path === '/auth/login' ? next() : void requirePortalUser(req, next, !SHOP_USER_PATHS.has(req.path)).catch(next),
);

portalRouter.get(
  '/me',
  route(async (req, res) => {
    const o = req.owner!;
    const r = await pool.query(
      `SELECT u.id, u.email, u.name, u.phone, u.role, u.must_change_password AS "mustChangePassword", t.id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode"
       FROM tenant_users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`,
      [o.sub],
    );
    res.json(r.rows[0]);
  }),
);

portalRouter.post(
  '/password',
  route(async (req, res) => {
    const o = req.owner!;
    const b = z.object({ current: z.string().min(1), next: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự').max(200) }).parse(req.body);
    const r = await pool.query<{ password_hash: string }>('SELECT password_hash FROM tenant_users WHERE id = $1', [o.sub]);
    if (!r.rows[0] || !(await verifyPassword(b.current, r.rows[0].password_hash))) throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
    await pool.query('UPDATE tenant_users SET password_hash = $2, must_change_password = false WHERE id = $1', [o.sub, await hashPassword(b.next)]);
    res.json({ ok: true });
  }),
);

// ---------- Dữ liệu shop ----------

portalRouter.get(
  '/overview',
  route(async (req, res) => {
    const tid = req.owner!.tenantId;
    const out = await withTenant(tid, async (db) => {
      const t = (
        await db.query(
          `SELECT t.name, t.code, t.status, p.name AS "planName", s.billing_cycle AS "billingCycle", s.status AS "subStatus",
                  s.current_period_end AS "periodEnd"
           FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled' LEFT JOIN plans p ON p.id = s.plan_id
           WHERE t.id = $1`,
          [tid],
        )
      ).rows[0];
      // invoices không bật RLS → luôn lọc tenant_id
      const inv = await db.query<{ id: string; code: string; total: number; paid_amount: number; status: string; due_date: Date; created_at: Date }>(
        "SELECT id, code, total, paid_amount, status, due_date, created_at FROM invoices WHERE tenant_id = $1 AND status = 'open' ORDER BY created_at",
        [tid],
      );
      const openInvoices = [];
      for (const i of inv.rows) {
        const items = await db.query('SELECT type, description, amount FROM invoice_items WHERE invoice_id = $1', [i.id]);
        openInvoices.push({
          id: i.id,
          code: i.code,
          total: i.total,
          paidAmount: i.paid_amount,
          dueDate: i.due_date,
          items: items.rows,
          payment: paymentInfo(i),
        });
      }
      const pos = await db.query(
        `SELECT terminal_no AS "terminalNo", machine_name AS "machineName", app_version AS "appVersion", last_seen_at AS "lastSeenAt"
         FROM pos_installations WHERE tenant_id = $1 AND revoked_at IS NULL ORDER BY terminal_no`,
        [tid],
      );
      const devices = await db.query(
        `SELECT d.serial, d.status, d.ownership, d.warranty_until AS "warrantyUntil", d.sold_at AS "soldAt", m.type, m.brand, m.model
         FROM devices d JOIN device_models m ON m.id = d.model_id WHERE d.tenant_id = $1 ORDER BY d.sold_at DESC NULLS LAST`,
        [tid],
      );
      const sync = await db.query<{ n: number; last: Date | null }>(
        'SELECT count(*)::int AS n, max(received_at) AS last FROM sync_records WHERE tenant_id = $1',
        [tid],
      );
      return {
        tenant: t,
        openInvoices,
        posInstallations: pos.rows,
        devices: devices.rows,
        sync: { records: sync.rows[0]!.n, lastReceivedAt: sync.rows[0]!.last },
      };
    });
    res.json(out);
  }),
);

portalRouter.get(
  '/invoices',
  route(async (req, res) => {
    const tid = req.owner!.tenantId;
    const rows = await withTenant(tid, async (db) => {
      const r = await db.query<{ id: string; code: string; total: number; paid_amount: number; status: string; due_date: Date; paid_at: Date | null; created_at: Date }>(
        "SELECT id, code, total, paid_amount, status, due_date, paid_at, created_at FROM invoices WHERE tenant_id = $1 AND status <> 'void' ORDER BY created_at DESC LIMIT 100",
        [tid],
      );
      return r.rows.map((i) => ({ id: i.id, code: i.code, total: i.total, paidAmount: i.paid_amount, status: i.status, dueDate: i.due_date, paidAt: i.paid_at, createdAt: i.created_at }));
    });
    res.json(rows);
  }),
);

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD');
/** Ngày (giờ VN) của phiếu trả hàng đồng bộ từ máy POS. */
const RETURN_DAY = "((r.data->>'created_at')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";

/**
 * Báo cáo bán hàng từ sync_records (dữ liệu máy POS đã đồng bộ). Ngày tính theo giờ Việt Nam.
 * Chỉ tính đơn đã thanh toán, chưa xoá.
 */
portalRouter.get(
  '/reports/sales',
  route(async (req, res) => {
    const tid = req.owner!.tenantId;
    const q = z.object({ from: isoDay, to: isoDay }).parse(req.query);
    if (q.from > q.to) throw new HttpError(400, 'Khoảng ngày không hợp lệ');
    if (Date.parse(q.to) - Date.parse(q.from) > 365 * 86_400_000) throw new HttpError(400, 'Xem tối đa 1 năm mỗi lần');
    const out = await withTenant(tid, async (db) => {
      const VN_DAY = "((o.data->>'created_at')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
      const PAID = `o.tenant_id = $1 AND o.entity = 'orders' AND o.deleted_at IS NULL AND o.data->>'status' = 'paid'
                    AND ${VN_DAY} BETWEEN $2::date AND $3::date`;
      const days = await db.query<{ day: string; orders: number; revenue: number }>(
        `SELECT to_char(${VN_DAY}, 'YYYY-MM-DD') AS day, count(*)::int AS orders, COALESCE(sum((o.data->>'total')::bigint), 0)::bigint AS revenue
         FROM sync_records o WHERE ${PAID} GROUP BY 1 ORDER BY 1`,
        [tid, q.from, q.to],
      );
      const top = await db.query<{ name: string; qty: number; revenue: number }>(
        `SELECT i.data->>'product_name' AS name, sum((i.data->>'qty')::int)::int AS qty, sum((i.data->>'line_total')::bigint)::bigint AS revenue
         FROM sync_records i JOIN sync_records o ON o.tenant_id = i.tenant_id AND o.entity = 'orders' AND o.id = i.data->>'order_id'
         WHERE i.tenant_id = $1 AND i.entity = 'order_items' AND i.deleted_at IS NULL AND ${PAID}
         GROUP BY 1 ORDER BY revenue DESC LIMIT 10`,
        [tid, q.from, q.to],
      );
      const methods = await db.query<{ method: string; amount: number }>(
        `SELECT p.data->>'method' AS method, sum((p.data->>'amount')::bigint)::bigint AS amount
         FROM sync_records p JOIN sync_records o ON o.tenant_id = p.tenant_id AND o.entity = 'orders' AND o.id = p.data->>'order_id'
         WHERE p.tenant_id = $1 AND p.entity = 'payments' AND p.deleted_at IS NULL AND p.data->>'status' = 'confirmed' AND ${PAID}
         GROUP BY 1 ORDER BY 2 DESC`,
        [tid, q.from, q.to],
      );
      // Trả hàng (phiếu order_returns từ máy POS) trừ vào doanh thu ngày trả
      const ret = await db.query<{ day: string; refunds: number }>(
        `SELECT to_char(${RETURN_DAY}, 'YYYY-MM-DD') AS day, COALESCE(sum((r.data->>'refund_amount')::bigint), 0)::bigint AS refunds
         FROM sync_records r WHERE r.tenant_id = $1 AND r.entity = 'order_returns' AND r.deleted_at IS NULL AND ${RETURN_DAY} BETWEEN $2::date AND $3::date
         GROUP BY 1`,
        [tid, q.from, q.to],
      );
      const byDay = new Map(days.rows.map((d) => [d.day, { ...d, revenue: Number(d.revenue), refunds: 0 }]));
      for (const r of ret.rows) {
        const d = byDay.get(r.day) ?? { day: r.day, orders: 0, revenue: 0, refunds: 0 };
        d.revenue -= Number(r.refunds);
        d.refunds += Number(r.refunds);
        byDay.set(r.day, d);
      }
      const merged = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
      const revenue = merged.reduce((s, d) => s + d.revenue, 0);
      const refunds = merged.reduce((s, d) => s + d.refunds, 0);
      const orders = merged.reduce((s, d) => s + d.orders, 0);
      return { from: q.from, to: q.to, revenue, refunds, orders, days: merged, topProducts: top.rows, methods: methods.rows };
    });
    res.json(out);
  }),
);

portalRouter.get(
  '/reports/day',
  route(async (req, res) => {
    const tid = req.owner!.tenantId;
    const { date } = z.object({ date: isoDay }).parse(req.query);
    const out = await withTenant(tid, async (db) => {
      const VN_DAY = "((o.data->>'created_at')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
      const PAID = `o.tenant_id = $1 AND o.entity = 'orders' AND o.deleted_at IS NULL AND o.data->>'status' = 'paid' AND ${VN_DAY} = $2::date`;
      // Mọi mặt hàng đã bán trong ngày (gộp theo tên), nhiều nhất trước
      const items = await db.query<{ name: string; qty: number; revenue: number }>(
        `SELECT i.data->>'product_name' AS name, sum((i.data->>'qty')::int)::int AS qty, sum((i.data->>'line_total')::bigint)::bigint AS revenue
         FROM sync_records i JOIN sync_records o ON o.tenant_id = i.tenant_id AND o.entity = 'orders' AND o.id = i.data->>'order_id'
         WHERE i.tenant_id = $1 AND i.entity = 'order_items' AND i.deleted_at IS NULL AND ${PAID}
         GROUP BY 1 ORDER BY revenue DESC, name`,
        [tid, date],
      );
      const orders = await db.query<{ id: string; code: string; createdAt: string; total: number; itemCount: number; method: string | null }>(
        `SELECT o.id, o.data->>'code' AS code, o.data->>'created_at' AS "createdAt", (o.data->>'total')::bigint AS total,
                (SELECT count(*)::int FROM sync_records i WHERE i.tenant_id = o.tenant_id AND i.entity = 'order_items' AND i.deleted_at IS NULL AND i.data->>'order_id' = o.id) AS "itemCount",
                (SELECT p.data->>'method' FROM sync_records p WHERE p.tenant_id = o.tenant_id AND p.entity = 'payments' AND p.deleted_at IS NULL AND p.data->>'order_id' = o.id LIMIT 1) AS method
         FROM sync_records o WHERE ${PAID} ORDER BY o.data->>'created_at'`,
        [tid, date],
      );
      const ret = await db.query<{ refunds: number }>(
        `SELECT COALESCE(sum((r.data->>'refund_amount')::bigint), 0)::bigint AS refunds FROM sync_records r
         WHERE r.tenant_id = $1 AND r.entity = 'order_returns' AND r.deleted_at IS NULL AND ${RETURN_DAY} = $2::date`,
        [tid, date],
      );
      const refunds = Number(ret.rows[0]?.refunds ?? 0);
      const revenue = orders.rows.reduce((s, o) => s + Number(o.total), 0) - refunds;
      return { date, revenue, refunds, orderCount: orders.rowCount ?? 0, items: items.rows, orders: orders.rows };
    });
    res.json(out);
  }),
);

// ---------- Chủ shop quản lý nhân viên thu ngân (bước M1) ----------

const staffSelect = `SELECT id, email, name, phone, role, is_active AS "isActive", must_change_password AS "mustChangePassword",
  last_login_at AS "lastLoginAt", created_at AS "createdAt" FROM tenant_users`;

portalRouter.get(
  '/staff',
  route(async (req, res) => {
    const r = await pool.query(`${staffSelect} WHERE tenant_id = $1 ORDER BY role DESC, created_at`, [req.owner!.tenantId]);
    res.json(r.rows);
  }),
);

portalRouter.post(
  '/staff',
  route(async (req, res) => {
    const b = z
      .object({
        email: z.email('Email không hợp lệ'),
        name: z.string().trim().min(1, 'Nhập tên').max(120),
        phone: optionalPhone,
      })
      .parse(req.body);
    const dup = await pool.query('SELECT 1 FROM tenant_users WHERE lower(email) = lower($1)', [b.email]);
    if (dup.rowCount) throw new HttpError(409, 'Email đã có tài khoản');
    // Giới hạn số nhân viên của gói (maxStaff)
    await withTenant(req.owner!.tenantId, (db) => assertStaffLimit(db, req.owner!.tenantId, 'cashiers'));
    const password = tempPassword();
    const r = await pool.query<{ id: string }>(
      "INSERT INTO tenant_users (tenant_id, email, name, phone, password_hash, role) VALUES ($1, $2, $3, $4, $5, 'cashier') RETURNING id",
      [req.owner!.tenantId, b.email.toLowerCase(), b.name, b.phone ?? null, await hashPassword(password)],
    );
    res.status(201).json({ id: r.rows[0]!.id, email: b.email.toLowerCase(), password });
  }),
);

/** Chỉ thao tác trên thu ngân của chính shop mình (không đụng tài khoản chủ shop). */
async function ownCashier(req: Request): Promise<string> {
  const id = z.uuid().parse(req.params['id']);
  const r = await pool.query("SELECT 1 FROM tenant_users WHERE id = $1 AND tenant_id = $2 AND role = 'cashier'", [id, req.owner!.tenantId]);
  if (!r.rowCount) throw notFound('Không tìm thấy nhân viên');
  return id;
}

portalRouter.post(
  '/staff/:id/reset-password',
  route(async (req, res) => {
    const id = await ownCashier(req);
    const password = tempPassword();
    await pool.query('UPDATE tenant_users SET password_hash = $2, must_change_password = true WHERE id = $1', [id, await hashPassword(password)]);
    res.json({ password });
  }),
);

portalRouter.post(
  '/staff/:id/active',
  route(async (req, res) => {
    const id = await ownCashier(req);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    if (active) {
      const cur = await pool.query<{ is_active: boolean }>('SELECT is_active FROM tenant_users WHERE id = $1', [id]);
      if (!cur.rows[0]?.is_active) await withTenant(req.owner!.tenantId, (db) => assertStaffLimit(db, req.owner!.tenantId, 'cashiers'));
    }
    await pool.query('UPDATE tenant_users SET is_active = $2 WHERE id = $1', [id, active]);
    res.json({ ok: true });
  }),
);

// ---------- Mạng của cửa hàng: thu ngân chỉ đăng nhập ở các mạng này (license/network.ts) ----------

portalRouter.get(
  '/networks',
  route(async (req, res) => {
    const r = await withTenant(req.owner!.tenantId, (db) =>
      db.query('SELECT id, ip, label, source, created_at AS "createdAt" FROM tenant_networks WHERE tenant_id = $1 ORDER BY created_at', [req.owner!.tenantId]),
    );
    res.json(r.rows);
  }),
);

portalRouter.post(
  '/networks',
  route(async (req, res) => {
    // ip: web gửi IP trình duyệt của chủ shop ("thêm mạng đang dùng") hoặc chủ shop gõ IP thu ngân bị chặn báo
    const b = z.object({ ip: z.string().trim().max(64), label: z.string().trim().max(60).optional() }).parse(req.body);
    const key = networkKey(b.ip);
    if (!key) throw new HttpError(400, 'Địa chỉ IP không hợp lệ (vd 113.161.10.25)');
    const r = await withTenant(req.owner!.tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO tenant_networks (tenant_id, ip, label, source) VALUES ($1, $2, $3, 'portal')
         ON CONFLICT (tenant_id, ip) DO NOTHING RETURNING id`,
        [req.owner!.tenantId, key, b.label || null],
      ),
    );
    if (!r.rowCount) throw new HttpError(409, 'Mạng này đã có trong danh sách');
    res.status(201).json({ id: r.rows[0]!.id, ip: key });
  }),
);

portalRouter.delete(
  '/networks/:id',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const r = await withTenant(req.owner!.tenantId, (db) => db.query('DELETE FROM tenant_networks WHERE id = $1 AND tenant_id = $2', [id, req.owner!.tenantId]));
    if (!r.rowCount) throw notFound('Không tìm thấy mạng');
    res.json({ ok: true });
  }),
);

// ---------- Phiếu thu chi thu ngân lập: chủ shop duyệt (dữ liệu đồng bộ cash_entries trên cloud) ----------

const CASH_ENTRY_FIELDS = `id, data->>'type' AS type, (data->>'amount')::bigint AS amount, data->>'category' AS category,
  data->>'method' AS method, data->>'note' AS note, data->>'occurred_at' AS "occurredAt", data->>'requested_by' AS "requestedBy",
  data->>'status' AS status, data->>'reviewed_by' AS "reviewedBy", data->>'reviewed_at' AS "reviewedAt", data->>'review_note' AS "reviewNote"`;

portalRouter.get(
  '/cash-entries',
  route(async (req, res) => {
    const t = req.owner!.tenantId;
    const out = await withTenant(t, async (db) => {
      const base = `SELECT ${CASH_ENTRY_FIELDS} FROM sync_records WHERE tenant_id = $1 AND entity = 'cash_entries' AND deleted_at IS NULL`;
      const pending = await db.query(`${base} AND data->>'status' = 'pending' ORDER BY data->>'occurred_at' DESC LIMIT 200`, [t]);
      const reviewed = await db.query(`${base} AND data->>'reviewed_at' IS NOT NULL ORDER BY data->>'reviewed_at' DESC LIMIT 30`, [t]);
      return { pending: pending.rows, reviewed: reviewed.rows };
    });
    res.json(out);
  }),
);

portalRouter.post(
  '/cash-entries/:id/review',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const b = z.object({ approve: z.boolean(), note: z.string().trim().max(200).optional() }).parse(req.body);
    if (!b.approve && !b.note) throw new HttpError(400, 'Nhập lý do từ chối để thu ngân biết');
    const t = req.owner!.tenantId;
    const owner = await pool.query<{ name: string }>('SELECT name FROM tenant_users WHERE id = $1', [req.owner!.sub]);
    await withTenant(t, async (db) => {
      const cur = await db.query<{ data: Record<string, unknown>; version: number }>(
        "SELECT data, version FROM sync_records WHERE tenant_id = $1 AND entity = 'cash_entries' AND id = $2 AND deleted_at IS NULL FOR UPDATE",
        [t, id],
      );
      const row = cur.rows[0];
      if (!row) throw notFound('Không tìm thấy phiếu');
      if (row.data['status'] !== 'pending') throw new HttpError(409, 'Phiếu không còn chờ duyệt (đã được duyệt / từ chối trên máy bán hàng?)');
      // Ghi như một máy "portal": bản mới hơn (updated_at, version) → máy POS kéo về ghi đè
      const now = new Date().toISOString();
      const version = row.version + 1;
      const data = {
        ...row.data,
        status: b.approve ? 'approved' : 'rejected',
        reviewed_by: owner.rows[0]?.name ?? 'Chủ cửa hàng',
        reviewed_at: now,
        review_note: b.note || null,
        updated_at: now,
        version,
        device_id: 'portal',
      };
      await db.query(
        `UPDATE sync_records SET data = $3, updated_at = $4, version = $5, device_id = 'portal', seq = nextval('sync_seq'), received_at = now()
         WHERE tenant_id = $1 AND entity = 'cash_entries' AND id = $2`,
        [t, id, JSON.stringify(data), now, version],
      );
      await notifyTenant(db, t, 'sync');
    });
    res.json({ ok: true });
  }),
);

// ---------- Admin quản lý tài khoản chủ shop ----------

// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
ownerAdminRouter.use(requireAdmin('super_admin'));

ownerAdminRouter.get(
  '/tenants/:id/owners',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const r = await withAdmin((db) =>
      db.query(
        `SELECT id, email, name, phone, is_active AS "isActive", must_change_password AS "mustChangePassword", last_login_at AS "lastLoginAt", created_at AS "createdAt"
         FROM tenant_users WHERE tenant_id = $1 ORDER BY created_at`,
        [id],
      ),
    );
    res.json(r.rows);
  }),
);

ownerAdminRouter.post(
  '/tenants/:id/owners',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const b = z
      .object({
        email: z.email('Email không hợp lệ'),
        name: z.string().trim().min(1, 'Nhập tên').max(120),
        phone: optionalPhone,
      })
      .parse(req.body);
    const password = tempPassword();
    const out = await withAdmin(async (db) => {
      const t = await db.query('SELECT 1 FROM tenants WHERE id = $1', [id]);
      if (!t.rowCount) throw notFound('Không tìm thấy cửa hàng');
      const dup = await db.query('SELECT 1 FROM tenant_users WHERE lower(email) = lower($1)', [b.email]);
      if (dup.rowCount) throw new HttpError(409, 'Email đã có tài khoản');
      const r = await db.query<{ id: string }>(
        'INSERT INTO tenant_users (tenant_id, email, name, phone, password_hash, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [id, b.email.toLowerCase(), b.name, b.phone ?? null, await hashPassword(password), req.admin!.sub],
      );
      await audit(db, req.admin!.sub, 'owner.create', 'tenant_user', r.rows[0]!.id, { tenantId: id, email: b.email });
      return { id: r.rows[0]!.id, email: b.email.toLowerCase(), password };
    });
    res.status(201).json(out);
  }),
);

ownerAdminRouter.post(
  '/owners/:id/reset-password',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const password = tempPassword();
    await withAdmin(async (db) => {
      const r = await db.query('UPDATE tenant_users SET password_hash = $2, must_change_password = true WHERE id = $1', [id, await hashPassword(password)]);
      if (!r.rowCount) throw notFound('Không tìm thấy tài khoản');
      await audit(db, req.admin!.sub, 'owner.reset_password', 'tenant_user', id);
    });
    res.json({ password });
  }),
);

ownerAdminRouter.post(
  '/owners/:id/active',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    await withAdmin(async (db) => {
      const r = await db.query('UPDATE tenant_users SET is_active = $2 WHERE id = $1', [id, active]);
      if (!r.rowCount) throw notFound('Không tìm thấy tài khoản');
      await audit(db, req.admin!.sub, active ? 'owner.enable' : 'owner.disable', 'tenant_user', id);
    });
    res.json({ ok: true });
  }),
);
