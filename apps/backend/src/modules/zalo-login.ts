/**
 * Đăng nhập bằng Zalo (bước Z1) cho từng ứng dụng: Web Admin, Cổng chủ shop, App bán hàng (mobile), Kỹ thuật viên.
 * Mỗi ứng dụng một ứng dụng Zalo for Developers riêng — Admin cấu hình trong web (Tích hợp → Đăng nhập Zalo).
 *
 * Luồng (OAuth v4 + PKCE):
 * 1. POST /auth/zalo/start { app, returnTo, device? } (+ Bearer khi muốn LIÊN KẾT tài khoản đang đăng nhập) → { url }
 * 2. Người dùng đồng ý trên Zalo → GET /auth/zalo/callback?code&state: đổi code lấy access token, đọc id Zalo.
 *    Liên kết → lưu oauth_identities; đăng nhập → tìm tài khoản đã liên kết. Xong chuyển về returnTo kèm
 *    ?zalo_ticket=… (hoặc ?zalo_linked=1 / ?zalo_error=…). Token đăng nhập không bao giờ nằm trên URL.
 * 3. POST /auth/zalo/redeem { ticket } (dùng một lần, 2 phút) → token Admin / chủ shop, hoặc license máy bán hàng.
 * Khác: GET /auth/zalo/apps (ứng dụng nào đang bật — để hiện nút), GET/DELETE /auth/zalo/link?app= (xem / gỡ liên kết),
 * GET /admin/integrations/zalo, PUT /admin/integrations/zalo/:app (chỉ super_admin).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { signAdminToken, signOwnerToken, verifyAdminToken, verifyOwnerToken } from '../auth/jwt.js';
import { config } from '../config.js';
import { pool, withAdmin, withTenant } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, route } from '../http/errors.js';
import { authPos, loginDevice, refreshSchema } from './pos.js';

export const ZALO_APPS = ['admin', 'portal', 'pos', 'tech'] as const;
export type ZaloApp = (typeof ZALO_APPS)[number];

export const ZALO_APP_LABEL: Record<ZaloApp, string> = {
  admin: 'Web Admin',
  portal: 'Cổng chủ shop',
  pos: 'App bán hàng (điện thoại)',
  tech: 'Kỹ thuật viên',
};

const SETTINGS_KEY = 'zalo_login';
const FLOW_MINUTES = 10;
const TICKET_MINUTES = 2;

const ZALO_PERMISSION_URL = `${config.ZALO_OAUTH_URL}/v4/permission`;
const ZALO_TOKEN_URL = `${config.ZALO_OAUTH_URL}/v4/access_token`;
const ZALO_ME_URL = `${config.ZALO_GRAPH_URL}/v2.0/me?fields=id,name,picture`;

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
let http: FetchFn = (...a) => fetch(...a);
/** Kiểm thử: thay gọi API Zalo bằng hàm giả. */
export function setZaloHttp(fn: FetchFn | null): void {
  http = fn ?? ((...a) => fetch(...a));
}

// ---------- Cấu hình (secret mã hoá AES-GCM bằng khoá suy từ JWT_SECRET) ----------

interface StoredApp {
  enabled: boolean;
  appId: string;
  secret: string | null; // iv.tag.data (base64url)
}
type StoredConfig = Partial<Record<ZaloApp, StoredApp>>;

const cryptoKey = createHash('sha256').update(`zalo-login:${config.JWT_SECRET}`).digest();

function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cryptoKey, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

function decrypt(enc: string): string {
  const [iv, tag, data] = enc.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', cryptoKey, iv!);
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(data!), d.final()]).toString('utf8');
}

async function loadConfig(): Promise<StoredConfig> {
  const r = await pool.query<{ value: StoredConfig }>('SELECT value FROM system_settings WHERE key = $1', [SETTINGS_KEY]);
  return r.rows[0]?.value ?? {};
}

/** Ứng dụng đã bật và đủ App ID + Secret. */
async function appConfig(app: ZaloApp): Promise<{ appId: string; secret: string } | null> {
  const c = (await loadConfig())[app];
  if (!c?.enabled || !c.appId || !c.secret) return null;
  try {
    return { appId: c.appId, secret: decrypt(c.secret) };
  } catch {
    return null; // JWT_SECRET đổi → secret cũ không giải được, Admin nhập lại
  }
}

/** Địa chỉ Zalo gọi về sau khi người dùng đồng ý — phải khai đúng trong ứng dụng Zalo for Developers. */
function callbackUrl(req: Request): string {
  const base = config.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`;
  return `${base}/auth/zalo/callback`;
}

// ---------- Admin: cấu hình ----------

export const zaloAdminRouter = Router();
zaloAdminRouter.use(requireAdmin('super_admin'));

zaloAdminRouter.get(
  '/zalo',
  route(async (req, res) => {
    const c = await loadConfig();
    res.json({
      callbackUrl: callbackUrl(req),
      apps: ZALO_APPS.map((app) => ({
        app,
        label: ZALO_APP_LABEL[app],
        enabled: c[app]?.enabled ?? false,
        appId: c[app]?.appId ?? '',
        hasSecret: !!c[app]?.secret,
      })),
    });
  }),
);

zaloAdminRouter.put(
  '/zalo/:app',
  route(async (req, res) => {
    const app = z.enum(ZALO_APPS).parse(req.params['app']);
    const b = z
      .object({
        enabled: z.boolean(),
        appId: z.string().trim().regex(/^\d{0,30}$/, 'App ID của Zalo là dãy số'),
        // Bỏ trống = giữ secret cũ
        secret: z.string().trim().max(200).optional(),
      })
      .parse(req.body);
    const c = await loadConfig();
    const prev = c[app];
    const next: StoredApp = { enabled: b.enabled, appId: b.appId, secret: b.secret ? encrypt(b.secret) : (prev?.secret ?? null) };
    if (next.enabled && (!next.appId || !next.secret)) throw new HttpError(400, 'Nhập App ID và Secret key trước khi bật');
    c[app] = next;
    await withAdmin(async (db) => {
      await db.query(
        `INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES ($1, $2, now(), $3)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [SETTINGS_KEY, JSON.stringify(c), req.admin!.sub],
      );
      await db.query("INSERT INTO audit_logs (actor_id, action, entity, entity_id, data) VALUES ($1, 'zalo_login.config', 'system_settings', NULL, $2)", [
        req.admin!.sub,
        JSON.stringify({ app, enabled: next.enabled, appId: next.appId, secretChanged: !!b.secret }),
      ]);
    });
    res.json({ app, enabled: next.enabled, appId: next.appId, hasSecret: !!next.secret });
  }),
);

// ---------- Đăng nhập / liên kết ----------

export const zaloLoginRouter = Router();

const b64url = (b: Buffer) => b.toString('base64url');

/** Bản APK app bán hàng (Capacitor) chạy trang ở https://localhost trên chính điện thoại. */
const APK_ORIGIN = 'https://localhost';

/** Chỉ cho quay về trang web của hệ thống (chống chuyển hướng sang trang lạ kèm ticket). */
function checkReturnTo(raw: string, app: ZaloApp): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, 'Địa chỉ quay về không hợp lệ');
  }
  const allowed = new Set<string>();
  if (config.PUBLIC_WEB_URL) allowed.add(new URL(config.PUBLIC_WEB_URL).origin);
  if (app === 'pos') allowed.add(APK_ORIGIN);
  // Chạy thử trên máy (http://localhost:3000, :5180…) — https://localhost chỉ dành cho bản APK
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname) && process.env['NODE_ENV'] !== 'production';
  if (!allowed.has(u.origin) && !local) throw new HttpError(400, 'Địa chỉ quay về không thuộc hệ thống');
  u.searchParams.delete('zalo_ticket');
  u.searchParams.delete('zalo_error');
  u.searchParams.delete('zalo_linked');
  return u.toString();
}

/** Người đang đăng nhập (khi liên kết): token Admin cho admin/tech, chủ shop cho portal, license máy cho pos. */
async function linkSubject(req: Request, app: ZaloApp): Promise<{ adminUserId?: string; tenantUserId?: string } | null> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  try {
    if (app === 'admin' || app === 'tech') return { adminUserId: (await verifyAdminToken(token)).sub };
    if (app === 'portal') return { tenantUserId: (await verifyOwnerToken(token)).sub };
  } catch {
    throw new HttpError(401, 'Phiên đăng nhập hết hạn — đăng nhập lại rồi liên kết');
  }
  const claims = await authPos(token, req.headers['x-device-id']);
  const r = await withTenant(claims.tenant.id, (db) =>
    db.query<{ last_user_id: string | null }>('SELECT last_user_id FROM pos_installations WHERE id = $1', [claims.sub]),
  );
  const userId = r.rows[0]?.last_user_id;
  if (!userId) throw new HttpError(400, 'Máy này kích hoạt bằng mã, chưa đăng nhập tài khoản — đăng nhập bằng email trước rồi liên kết Zalo');
  return { tenantUserId: userId };
}

zaloLoginRouter.get(
  '/apps',
  route(async (_req, res) => {
    const c = await loadConfig();
    res.json(Object.fromEntries(ZALO_APPS.map((a) => [a, !!(c[a]?.enabled && c[a]?.appId && c[a]?.secret)])));
  }),
);

const startSchema = z.object({
  app: z.enum(ZALO_APPS),
  returnTo: z.string().max(500),
  device: refreshSchema.optional(),
});

zaloLoginRouter.post(
  '/start',
  route(async (req, res) => {
    const b = startSchema.parse(req.body);
    const cfg = await appConfig(b.app);
    if (!cfg) throw new HttpError(400, 'Chưa bật đăng nhập Zalo cho ứng dụng này');
    const returnTo = checkReturnTo(b.returnTo, b.app);
    const link = await linkSubject(req, b.app);
    if (b.app === 'pos' && !link && !b.device) throw new HttpError(400, 'Thiếu thông tin máy');

    const state = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    await pool.query('DELETE FROM oauth_flows WHERE expires_at < now()');
    await pool.query(
      `INSERT INTO oauth_flows (state, app, code_verifier, return_to, link_admin_user_id, link_tenant_user_id, device, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(mins => $8))`,
      [state, b.app, verifier, returnTo, link?.adminUserId ?? null, link?.tenantUserId ?? null, b.device ? JSON.stringify(b.device) : null, FLOW_MINUTES],
    );
    const url = new URL(ZALO_PERMISSION_URL);
    url.searchParams.set('app_id', cfg.appId);
    url.searchParams.set('redirect_uri', callbackUrl(req));
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('state', state);
    res.json({ url: url.toString() });
  }),
);

/** Đổi code lấy access token rồi đọc id + tên Zalo. */
async function zaloProfile(cfg: { appId: string; secret: string }, code: string, verifier: string): Promise<{ id: string; name: string | null; avatar: string | null }> {
  const tokenRes = await http(ZALO_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', secret_key: cfg.secret },
    body: new URLSearchParams({ code, app_id: cfg.appId, grant_type: 'authorization_code', code_verifier: verifier }).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const tok = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: number; error_description?: string };
  if (!tok.access_token) throw new Error(`Zalo từ chối mã đăng nhập${tok.error_description ? `: ${tok.error_description}` : ''}`);
  const meRes = await http(ZALO_ME_URL, { headers: { access_token: tok.access_token }, signal: AbortSignal.timeout(10_000) });
  const me = (await meRes.json().catch(() => ({}))) as { id?: string; name?: string; picture?: { data?: { url?: string } }; error?: number; message?: string };
  if (!me.id) throw new Error(`Không đọc được tài khoản Zalo${me.message ? `: ${me.message}` : ''}`);
  return { id: String(me.id), name: me.name ?? null, avatar: me.picture?.data?.url ?? null };
}

function back(returnTo: string, params: Record<string, string>): string {
  const u = new URL(returnTo);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

interface FlowRow {
  state: string;
  app: ZaloApp;
  code_verifier: string;
  return_to: string;
  link_admin_user_id: string | null;
  link_tenant_user_id: string | null;
}

zaloLoginRouter.get(
  '/callback',
  route(async (req, res) => {
    const state = String(req.query['state'] ?? '');
    const code = String(req.query['code'] ?? '');
    const r = await pool.query<FlowRow>(
      'SELECT state, app, code_verifier, return_to, link_admin_user_id, link_tenant_user_id FROM oauth_flows WHERE state = $1 AND ticket IS NULL AND expires_at > now()',
      [state],
    );
    const flow = r.rows[0];
    if (!flow) throw new HttpError(400, 'Phiên đăng nhập Zalo đã hết hạn — thử lại từ đầu');
    const fail = async (msg: string) => {
      await pool.query('DELETE FROM oauth_flows WHERE state = $1', [state]);
      res.redirect(303, back(flow.return_to, { zalo_error: msg }));
    };
    if (!code) return fail('Bạn đã huỷ đăng nhập Zalo');
    const cfg = await appConfig(flow.app);
    if (!cfg) return fail('Đăng nhập Zalo đã bị tắt');

    let profile;
    try {
      profile = await zaloProfile(cfg, code, flow.code_verifier);
    } catch (err) {
      return fail((err as Error).message);
    }

    // Liên kết tài khoản đang đăng nhập
    if (flow.link_admin_user_id || flow.link_tenant_user_id) {
      const taken = await pool.query<{ admin_user_id: string | null; tenant_user_id: string | null }>(
        "SELECT admin_user_id, tenant_user_id FROM oauth_identities WHERE provider = 'zalo' AND app = $1 AND provider_user_id = $2",
        [flow.app, profile.id],
      );
      const t = taken.rows[0];
      if (t && t.admin_user_id !== flow.link_admin_user_id && t.tenant_user_id !== flow.link_tenant_user_id) {
        return fail('Tài khoản Zalo này đã liên kết với người dùng khác');
      }
      const col = flow.link_admin_user_id ? 'admin_user_id' : 'tenant_user_id';
      const subject = flow.link_admin_user_id ?? flow.link_tenant_user_id;
      // Mỗi người một Zalo / ứng dụng: liên kết mới thay liên kết cũ
      await pool.query(`DELETE FROM oauth_identities WHERE provider = 'zalo' AND app = $1 AND ${col} = $2`, [flow.app, subject]);
      await pool.query(
        `INSERT INTO oauth_identities (provider, app, provider_user_id, ${col}, display_name, avatar_url) VALUES ('zalo', $1, $2, $3, $4, $5)`,
        [flow.app, profile.id, subject, profile.name, profile.avatar],
      );
      await pool.query('DELETE FROM oauth_flows WHERE state = $1', [state]);
      return res.redirect(303, back(flow.return_to, { zalo_linked: '1' }));
    }

    // Đăng nhập: tài khoản Zalo phải được liên kết trước (đăng nhập bằng email một lần rồi bấm "Liên kết Zalo")
    const idr = await pool.query<{ id: string; admin_user_id: string | null; tenant_user_id: string | null }>(
      "SELECT id, admin_user_id, tenant_user_id FROM oauth_identities WHERE provider = 'zalo' AND app = $1 AND provider_user_id = $2",
      [flow.app, profile.id],
    );
    const ident = idr.rows[0];
    if (!ident) return fail(`Zalo “${profile.name ?? profile.id}” chưa liên kết tài khoản nào — đăng nhập bằng email rồi bấm “Liên kết Zalo”`);
    await pool.query('UPDATE oauth_identities SET last_login_at = now(), display_name = $2, avatar_url = $3 WHERE id = $1', [ident.id, profile.name, profile.avatar]);
    const ticket = b64url(randomBytes(32));
    await pool.query(
      'UPDATE oauth_flows SET ticket = $2, result = $3, expires_at = now() + make_interval(mins => $4) WHERE state = $1',
      [state, ticket, JSON.stringify(ident.admin_user_id ? { adminUserId: ident.admin_user_id } : { tenantUserId: ident.tenant_user_id }), TICKET_MINUTES],
    );
    res.redirect(303, back(flow.return_to, { zalo_ticket: ticket }));
  }),
);

zaloLoginRouter.post(
  '/redeem',
  route(async (req, res) => {
    const { ticket } = z.object({ ticket: z.string().min(20).max(100) }).parse(req.body);
    // Dùng một lần: xoá ngay khi lấy
    const r = await pool.query<{ app: ZaloApp; result: { adminUserId?: string; tenantUserId?: string }; device: z.infer<typeof refreshSchema> | null }>(
      'DELETE FROM oauth_flows WHERE ticket = $1 AND expires_at > now() RETURNING app, result, device',
      [ticket],
    );
    const f = r.rows[0];
    if (!f) throw new HttpError(400, 'Mã đăng nhập Zalo đã hết hạn — thử lại');

    if (f.result.adminUserId) {
      const u = await withAdmin(async (db) => {
        const q = await db.query<{ id: string; email: string; name: string; role: 'super_admin' | 'technician'; is_active: boolean }>(
          'SELECT id, email, name, role, is_active FROM admin_users WHERE id = $1',
          [f.result.adminUserId],
        );
        return q.rows[0];
      });
      if (!u?.is_active) throw new HttpError(403, 'Tài khoản đã bị khoá');
      await withAdmin((db) => db.query('UPDATE admin_users SET last_login_at = now() WHERE id = $1', [u.id]));
      const token = await signAdminToken({ sub: u.id, role: u.role, email: u.email });
      return res.json({ app: f.app, token, user: { id: u.id, email: u.email, name: u.name, role: u.role } });
    }

    const q = await pool.query<{ id: string; tenant_id: string; name: string; email: string; role: 'owner' | 'cashier'; is_active: boolean; must_change_password: boolean }>(
      'SELECT id, tenant_id, name, email, role, is_active, must_change_password FROM tenant_users WHERE id = $1',
      [f.result.tenantUserId],
    );
    const u = q.rows[0];
    if (!u?.is_active) throw new HttpError(403, 'Tài khoản đã bị khoá');
    if (f.app === 'pos') {
      if (!f.device) throw new HttpError(400, 'Thiếu thông tin máy');
      return res.json({ app: f.app, ...(await loginDevice(u, f.device, 'zalo', req.ip)) });
    }
    if (u.role !== 'owner') throw new HttpError(403, 'Tài khoản thu ngân chỉ đăng nhập app bán hàng');
    await pool.query('UPDATE tenant_users SET last_login_at = now() WHERE id = $1', [u.id]);
    const token = await signOwnerToken({ sub: u.id, tenantId: u.tenant_id, email: u.email });
    res.json({ app: f.app, token, user: { id: u.id, email: u.email, name: u.name, mustChangePassword: u.must_change_password } });
  }),
);

/** Liên kết Zalo của người đang đăng nhập (để hiện “Đã liên kết: Tên Zalo” / nút gỡ). */
zaloLoginRouter.get(
  '/link',
  route(async (req, res) => {
    const app = z.enum(ZALO_APPS).parse(req.query['app']);
    const s = await linkSubject(req, app);
    if (!s) throw new HttpError(401, 'Chưa đăng nhập');
    const col = s.adminUserId ? 'admin_user_id' : 'tenant_user_id';
    const r = await pool.query<{ display_name: string | null; avatar_url: string | null; created_at: Date }>(
      `SELECT display_name, avatar_url, created_at FROM oauth_identities WHERE provider = 'zalo' AND app = $1 AND ${col} = $2`,
      [app, s.adminUserId ?? s.tenantUserId],
    );
    const i = r.rows[0];
    res.json(i ? { linked: true, name: i.display_name, avatar: i.avatar_url, linkedAt: i.created_at } : { linked: false });
  }),
);

zaloLoginRouter.delete(
  '/link',
  route(async (req, res) => {
    const app = z.enum(ZALO_APPS).parse(req.query['app']);
    const s = await linkSubject(req, app);
    if (!s) throw new HttpError(401, 'Chưa đăng nhập');
    const col = s.adminUserId ? 'admin_user_id' : 'tenant_user_id';
    await pool.query(`DELETE FROM oauth_identities WHERE provider = 'zalo' AND app = $1 AND ${col} = $2`, [app, s.adminUserId ?? s.tenantUserId]);
    res.json({ ok: true });
  }),
);
