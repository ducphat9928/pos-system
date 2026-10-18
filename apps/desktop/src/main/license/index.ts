import { hostname, platform, release } from 'node:os';
import { app } from 'electron';
import type { LicenseResponse, PlanFeatures } from '@pos/shared-types';
import type { LicenseState, PosBilling, PosUser } from '@shared/ipc';
import { daysUntil, licensePhase, shopTypeAllows, shopTypePreset, type ShopTypePreset } from '@pos/shared-types';
import { getDb, getDeviceId, nowIso } from '../db/database';
import { effectiveTime, offlineStatus } from './clock';
import { GZIP_MIN_BYTES, gzipText } from '../sync-schedule';
import { verifyLicenseToken, verifyUnlockToken } from './verify';

/**
 * License của máy này: lưu trong bảng settings (local), kiểm chữ ký offline.
 * Mạng chỉ cần khi kích hoạt / làm mới; mất mạng app vẫn chạy theo license đã lưu.
 */

const K = {
  token: 'license_token',
  serverUrl: 'license_server_url',
  maxSeen: 'license_max_seen', // thời điểm lớn nhất từng thấy (ms) — chống lùi giờ máy
  lastRefresh: 'license_last_refresh',
  revoked: 'license_revoked',
  unlock: 'license_unlock_token', // mã mở khoá khẩn cấp 72 giờ
  softBypass: 'license_soft_bypass_date', // ngày (yyyy-mm-dd) đã bấm "Dùng tạm hôm nay"
  user: 'pos_user', // người đăng nhập (app mobile, POST /pos/login) — JSON PosUser
} as const;

/** Giai đoạn vẫn bán hàng bình thường. */
const SELLING_PHASES = new Set(['ok', 'expiring', 'grace']);

// Bản cài đặt địa chỉ máy chủ thật lúc build: MAIN_VITE_DEFAULT_SERVER=https://... pnpm --filter @pos/desktop dist
const DEFAULT_SERVER = import.meta.env?.MAIN_VITE_DEFAULT_SERVER || 'http://localhost:4000';
const REQUEST_TIMEOUT_MS = 10_000;

function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function setSetting(key: string, value: string | null): void {
  if (value === null) getDb().prepare('DELETE FROM settings WHERE key = ?').run(key);
  else getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Thông tin để mở kết nối realtime (src/main/realtime.ts); null khi chưa kích hoạt. */
export function posConnection(): { serverUrl: string; token: string; deviceId: string } | null {
  const token = getSetting(K.token);
  return token ? { serverUrl: serverUrl(), token, deviceId: getDeviceId() } : null;
}

function serverUrl(): string {
  return getSetting(K.serverUrl) ?? DEFAULT_SERVER;
}

/** Địa chỉ máy chủ đang dùng (kể cả khi chưa kích hoạt) — vd đọc hồ sơ hỗ trợ công khai. */
export function serverBaseUrl(): string {
  return serverUrl();
}

/**
 * Giờ dùng để tính hạn (license/clock.ts): không lùi về trước mốc lớn nhất từng thấy, cũng không trước
 * thời điểm máy chủ ký license (`iatMs`) — chặn chỉnh lùi giờ máy để kéo dài hạn khi offline.
 */
function effectiveNow(iatMs = 0): { now: number; rollback: boolean } {
  const maxSeen = Number(getSetting(K.maxSeen) ?? 0);
  const t = effectiveTime(Date.now(), maxSeen, iatMs);
  if (t.nextMaxSeen > maxSeen) setSetting(K.maxSeen, String(t.nextMaxSeen));
  return { now: t.now, rollback: t.rollback };
}

export function getLicenseState(): LicenseState {
  const base = { serverUrl: serverUrl(), deviceId: getDeviceId() };
  const token = getSetting(K.token);
  if (getSetting(K.revoked)) {
    let tenantName: string | null = null;
    try {
      tenantName = token ? verifyLicenseToken(token).tenant.name : null;
    } catch {
      /* token hỏng — vẫn báo bị thu hồi */
    }
    return { status: 'revoked', ...base, tenantName };
  }
  if (!token) return { status: 'none', ...base };

  let claims;
  try {
    claims = verifyLicenseToken(token);
  } catch (err) {
    console.error('[license] token không hợp lệ, cần kích hoạt lại:', (err as Error).message);
    return { status: 'none', ...base };
  }
  // Chép DB sang máy khác: deviceId khác → không dùng được license.
  if (claims.deviceId !== base.deviceId) return { status: 'none', ...base };

  const { now, rollback } = effectiveNow(claims.iat * 1000);
  const cancelled = claims.tenant.status === 'cancelled';
  // Mốc khoá = hạn đã lùi qua kỳ nghỉ (lockFrom); license cũ chưa có lockFrom thì dùng periodEnd.
  const phase = cancelled ? 'suspended' : licensePhase(claims.lockFrom ?? claims.periodEnd, now);
  const unlockUntil = validUnlockUntil(claims.tenant.id, now);
  const softBypassToday = getSetting(K.softBypass) === localDate(now);
  const offline = offlineStatus(claims.iat * 1000, claims.maxOfflineDays, now);
  return {
    status: 'active',
    ...base,
    claims,
    phase,
    daysLeft: daysUntil(claims.periodEnd, now),
    lastRefreshAt: getSetting(K.lastRefresh),
    clockRollback: rollback,
    unlockUntil,
    softBypassToday,
    offline,
    // Mã mở khoá khẩn cấp (Admin cấp) thắng mọi khoá; quá hạn chưa lên mạng thì khoá dù gói còn hạn
    canSell:
      unlockUntil !== null ||
      (!offline?.exceeded && (SELLING_PHASES.has(phase) || (phase === 'soft_locked' && softBypassToday))),
  };
}

/** yyyy-mm-dd theo giờ máy. */
function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function validUnlockUntil(tenantId: string, now: number): string | null {
  const token = getSetting(K.unlock);
  if (!token) return null;
  try {
    const u = verifyUnlockToken(token);
    if (u.tenantId !== tenantId || u.exp * 1000 <= now) return null;
    return new Date(u.exp * 1000).toISOString();
  } catch {
    return null;
  }
}

export function applyUnlock(code: string): LicenseState {
  const s = getLicenseState();
  if (s.status !== 'active') throw new Error('Máy chưa kích hoạt');
  let u;
  try {
    u = verifyUnlockToken(code.replace(/\s+/g, ''));
  } catch {
    throw new Error('Mã mở khoá không hợp lệ — sao chép lại đầy đủ từ tin nhắn');
  }
  if (u.tenantId !== s.claims.tenant.id) throw new Error('Mã mở khoá không dành cho cửa hàng này');
  if (u.exp * 1000 <= effectiveNow(s.claims.iat * 1000).now) throw new Error('Mã mở khoá đã hết hạn — xin mã mới');
  setSetting(K.unlock, code.replace(/\s+/g, ''));
  return getLicenseState();
}

export function useSoftLockToday(): LicenseState {
  const s = getLicenseState();
  if (s.status !== 'active' || s.phase !== 'soft_locked') return s;
  setSetting(K.softBypass, localDate(effectiveNow(s.claims.iat * 1000).now));
  return getLicenseState();
}

// ---------- Kiểm soát bán hàng theo giai đoạn ----------

const SALE_ALLOWANCE_MS = 12 * 60 * 60_000;
/** "Suất bán" cấp lúc bắt đầu đơn — chỉ trong bộ nhớ, tắt app là hết. */
let saleAllowedUntil = 0;

function lockedReason(s: Extract<LicenseState, { status: 'active' }>): string {
  if (s.offline?.exceeded) return `Máy đã quá ${s.offline.maxDays} ngày chưa kết nối Internet — bật mạng để xác thực rồi bán tiếp.`;
  if (s.phase === 'soft_locked') return 'Gói cước đã quá hạn. Gia hạn, hoặc bấm “Dùng tạm hôm nay” để tiếp tục bán.';
  return 'Gói cước đã hết hạn — đã khoá tạo đơn mới và in hoá đơn. Gia hạn để tiếp tục bán hàng.';
}

export function beginSale(): { ok: boolean; reason?: string } {
  const s = getLicenseState();
  if (s.status !== 'active') return { ok: false, reason: 'Máy chưa kích hoạt' };
  if (!s.canSell) return { ok: false, reason: lockedReason(s) };
  saleAllowedUntil = Date.now() + SALE_ALLOWANCE_MS;
  return { ok: true };
}

/** Mở đơn mới không qua giỏ hàng (gọi món cho bàn trống, nhận món QR): chặn khi gói đang khoá. */
export function assertCanSell(): void {
  const s = getLicenseState();
  if (s.status !== 'active') throw new Error('Máy chưa kích hoạt');
  if (!s.canSell) throw new Error(lockedReason(s));
}

/** Gọi trong orders.checkout: cho qua nếu đang được bán, hoặc đơn này đã được cấp suất bán lúc bắt đầu. */
export function assertCanCheckout(): void {
  const s = getLicenseState();
  if (s.status !== 'active') throw new Error('Máy chưa kích hoạt');
  if (!s.canSell && Date.now() > saleAllowedUntil) throw new Error(lockedReason(s));
  saleAllowedUntil = 0; // suất bán dùng một lần — đơn sau phải kiểm lại
}

/** Giỏ hàng trống (xoá giỏ / thanh toán xong) → trả suất bán. */
export function endSale(): void {
  saleAllowedUntil = 0;
}

/** Đang có đơn dở trên quầy (đã thêm món, chưa thanh toán / xoá giỏ) — không được khởi động lại app để cài bản mới. */
export function saleInProgress(): boolean {
  return Date.now() < saleAllowedUntil;
}

/** In hoá đơn: chặn khi đang khoá; vẫn cho in đơn vừa bán xong (≤ 1 giờ) để hoàn tất đơn đang dở. */
export function assertCanPrint(orderCreatedAt: string): void {
  const s = getLicenseState();
  if (s.status !== 'active') throw new Error('Máy chưa kích hoạt');
  if (s.canSell || Date.now() - Date.parse(orderCreatedAt) < 60 * 60_000) return;
  throw new Error('Gói cước đã hết hạn — đã khoá in hoá đơn. Gia hạn để tiếp tục.');
}

/** Hết hạn (đang khoá): chỉ cho thêm sản phẩm mới khi còn dưới 20 sản phẩm (ADMIN_PLAN mục 11.1). */
export const LOCKED_PRODUCT_LIMIT = 20;
export function assertCanAddProduct(currentCount: number): void {
  const s = getLicenseState();
  if (s.status === 'active' && !s.canSell && currentCount >= LOCKED_PRODUCT_LIMIT) {
    throw new Error(`Gói cước đã hết hạn — chỉ được có tối đa ${LOCKED_PRODUCT_LIMIT} sản phẩm. Gia hạn để thêm sản phẩm.`);
  }
}

/** Gói có tính năng này và loại hình cửa hàng dùng được (nail không có bếp / gọi món QR…). */
export function hasFeature(key: keyof PlanFeatures): boolean {
  const s = getLicenseState();
  return s.status === 'active' && s.claims.features[key] && shopTypeAllows(s.claims.tenant.shopType, key);
}

/** Cách hiển thị / tính năng theo loại hình cửa hàng; chưa có license = mặc định ('other'). */
export function currentShopType(): ShopTypePreset {
  const s = getLicenseState();
  return shopTypePreset(s.status === 'active' ? s.claims.tenant.shopType : null);
}

/** Chặn tính năng không có trong gói — kiểm ở main (giao diện chỉ để ẩn/disable cho dễ hiểu). */
export function requireFeature(key: keyof PlanFeatures, message: string): void {
  if (!hasFeature(key)) throw new Error(message);
}

async function post(url: string, body: unknown, token?: string): Promise<{ status: number; data: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ máy chủ.');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

function deviceInfo() {
  return {
    deviceId: getDeviceId(),
    machineName: hostname().slice(0, 100),
    appVersion: app.getVersion(),
    os: `${platform()} ${release()}`.slice(0, 60),
  };
}

/** Lưu license sau khi tự kiểm chữ ký — chặn trường hợp máy chủ dùng khoá khác với app. */
function store(res: LicenseResponse): void {
  const claims = verifyLicenseToken(res.token);
  if (claims.deviceId !== getDeviceId()) throw new Error('License trả về không thuộc máy này');
  setSetting(K.token, res.token);
  setSetting(K.lastRefresh, nowIso());
  setSetting(K.revoked, null);
}

function normalizeServer(url?: string): string {
  const server = (url?.trim() || serverUrl()).replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/.test(server)) throw new Error('Địa chỉ máy chủ không hợp lệ (vd: https://pos.tenmien.vn)');
  return server;
}

export async function activate(code: string, url?: string): Promise<LicenseState> {
  const server = normalizeServer(url);
  if (!code.trim()) throw new Error('Nhập mã kích hoạt');
  const { status, data } = await post(`${server}/pos/activate`, { code: code.trim(), ...deviceInfo() });
  if (status !== 200) throw new Error(String(data['error'] ?? `Kích hoạt thất bại (${status})`));
  store(data as unknown as LicenseResponse);
  setSetting(K.serverUrl, server);
  return getLicenseState();
}

export type { PosUser };

/** Người đang đăng nhập máy này; null = máy kích hoạt bằng mã. */
export function currentUser(): PosUser | null {
  const raw = getSetting(K.user);
  return raw ? (JSON.parse(raw) as PosUser) : null;
}

/** Đăng nhập bằng tài khoản chủ shop / thu ngân: máy chủ tự kích hoạt máy này (tính vào số máy của gói). */
export async function login(email: string, password: string, url?: string): Promise<LicenseState> {
  const server = normalizeServer(url);
  if (!email.trim() || !password) throw new Error('Nhập email và mật khẩu');
  const { status, data } = await post(`${server}/pos/login`, { email: email.trim(), password, ...deviceInfo() });
  if (status !== 200) throw new Error(String(data['error'] ?? `Đăng nhập thất bại (${status})`));
  store(data as unknown as LicenseResponse);
  setSetting(K.serverUrl, server);
  setSetting(K.user, JSON.stringify(data['user']));
  return getLicenseState();
}

// ---------- Đăng nhập Zalo (bước Z2, backend src/modules/zalo-login.ts) ----------

/** Đường dẫn cấp quyền Zalo để đăng nhập máy này; Zalo xong quay về `returnTo` kèm ?zalo_ticket=… */
export async function zaloLoginUrl(returnTo: string, url?: string): Promise<string> {
  const server = normalizeServer(url);
  const { status, data } = await post(`${server}/auth/zalo/start`, { app: 'pos', returnTo, device: deviceInfo() });
  if (status !== 200) throw new Error(String(data['error'] ?? `Không mở được đăng nhập Zalo (${status})`));
  return String(data['url']);
}

/** Đổi ticket (dùng một lần) lấy license + người dùng — như đăng nhập bằng mật khẩu. */
export async function zaloRedeem(ticket: string, url?: string): Promise<LicenseState> {
  const server = normalizeServer(url);
  const { status, data } = await post(`${server}/auth/zalo/redeem`, { ticket });
  if (status !== 200) throw new Error(String(data['error'] ?? `Đăng nhập Zalo thất bại (${status})`));
  store(data as unknown as LicenseResponse);
  setSetting(K.serverUrl, server);
  setSetting(K.user, JSON.stringify(data['user']));
  return getLicenseState();
}

/** Liên kết Zalo cho người đang đăng nhập máy này (xác thực bằng license). */
export async function zaloLinkUrl(returnTo: string): Promise<string> {
  return (await posRequest<{ url: string }>('POST', '/auth/zalo/start', { app: 'pos', returnTo }, 'Cần Internet để liên kết Zalo')).url;
}

export function zaloLinkStatus(): Promise<{ linked: boolean; name?: string | null }> {
  return posRequest('GET', '/auth/zalo/link?app=pos', undefined, 'Cần Internet để xem liên kết Zalo');
}

export async function zaloUnlink(): Promise<void> {
  await posRequest('DELETE', '/auth/zalo/link?app=pos', undefined, 'Cần Internet để gỡ liên kết Zalo');
}

/** Đăng xuất: bỏ license trên máy (dữ liệu bán hàng vẫn giữ, đơn chưa đồng bộ sẽ đẩy sau khi đăng nhập lại). */
export function logout(): LicenseState {
  setSetting(K.token, null);
  setSetting(K.user, null);
  setSetting(K.unlock, null);
  return getLicenseState();
}

export async function refreshLicense(): Promise<LicenseState> {
  const token = getSetting(K.token);
  if (!token) return getLicenseState();
  const { status, data } = await post(`${serverUrl()}/pos/license/refresh`, deviceInfo(), token);
  if (status === 200) store(data as unknown as LicenseResponse);
  else if (status === 403) setSetting(K.revoked, '1'); // Admin đã thu hồi máy
  else throw new Error(String(data['error'] ?? `Làm mới license thất bại (${status})`));
  return getLicenseState();
}

/** Gọi API /pos/* bằng license của máy này. */
export async function posRequest<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, offlineMessage = 'Không kết nối được máy chủ'): Promise<T> {
  const token = getSetting(K.token);
  if (!token) throw new Error('Máy chưa kích hoạt');
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-device-id': getDeviceId() };
  let payload: string | Uint8Array | undefined = body === undefined ? undefined : JSON.stringify(body);
  // Body lớn (đẩy đồng bộ 200 dòng…) → nén gzip, máy chủ tự giải nén: giảm ~70–80% dữ liệu gửi đi
  if (typeof payload === 'string' && payload.length >= GZIP_MIN_BYTES && typeof CompressionStream !== 'undefined') {
    payload = await gzipText(payload);
    headers['content-encoding'] = 'gzip';
  }
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, {
      method,
      headers,
      body: payload as BodyInit | undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error(offlineMessage);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 403) setSetting(K.revoked, '1');
  if (!res.ok) throw Object.assign(new Error(String(data['error'] ?? `Lỗi máy chủ (${res.status})`)), { status: res.status });
  return data as unknown as T;
}

const billingRequest = (method: 'GET' | 'POST', path: string, body?: unknown) =>
  posRequest<PosBilling>(method, path, body, 'Không kết nối được máy chủ — cần Internet để gia hạn.');

export function getBilling(): Promise<PosBilling> {
  return billingRequest('GET', '/pos/billing');
}

export function renew(opts: { planCode?: string; billingCycle?: 'monthly' | 'semiannual' | 'yearly' } = {}): Promise<PosBilling> {
  return billingRequest('POST', '/pos/billing/renew', opts);
}

const AUTO_REFRESH_MS = 6 * 60 * 60_000;
const CHECK_MS = 15 * 60_000;

/**
 * Làm mới ngầm lúc mở app và mỗi 6 giờ; lỗi mạng thì bỏ qua (offline-first).
 * Sắp / đã quá hạn bắt buộc lên mạng → thử mỗi 15 phút để có mạng lại là tự mở khoá.
 */
export function startLicenseAutoRefresh(): void {
  let lastTry = 0;
  const run = () => {
    lastTry = Date.now();
    void refreshLicense().catch((err: Error) => {
      console.warn('[license] làm mới thất bại (giữ license cũ):', err.message);
    });
  };
  setTimeout(run, 5_000);
  setInterval(() => {
    const s = getLicenseState();
    const urgent = s.status === 'active' && s.offline !== null && s.offline.daysLeft <= 2;
    if (urgent || Date.now() - lastTry >= AUTO_REFRESH_MS) run();
  }, CHECK_MS);
}
