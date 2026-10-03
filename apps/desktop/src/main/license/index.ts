import { hostname, platform, release } from 'node:os';
import { app } from 'electron';
import type { LicenseResponse, PlanFeatures } from '@pos/shared-types';
import type { LicenseState, PosBilling } from '@shared/ipc';
import { daysUntil, licensePhase } from '@shared/license-phase';
import { getDb, getDeviceId, nowIso } from '../db/database';
import { verifyLicenseToken } from './verify';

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
} as const;

const DEFAULT_SERVER = 'http://localhost:4000';
const REQUEST_TIMEOUT_MS = 10_000;
/** Giờ máy lùi quá 1 giờ so với mốc đã thấy → coi là chỉnh giờ. */
const ROLLBACK_TOLERANCE_MS = 60 * 60_000;

function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function setSetting(key: string, value: string | null): void {
  if (value === null) getDb().prepare('DELETE FROM settings WHERE key = ?').run(key);
  else getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

function serverUrl(): string {
  return getSetting(K.serverUrl) ?? DEFAULT_SERVER;
}

/** Giờ dùng để tính hạn: không bao giờ lùi về trước mốc lớn nhất từng thấy. */
function effectiveNow(): { now: number; rollback: boolean } {
  const real = Date.now();
  const maxSeen = Number(getSetting(K.maxSeen) ?? 0);
  if (real > maxSeen) setSetting(K.maxSeen, String(real));
  return { now: Math.max(real, maxSeen), rollback: real < maxSeen - ROLLBACK_TOLERANCE_MS };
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

  const { now, rollback } = effectiveNow();
  const cancelled = claims.tenant.status === 'cancelled';
  return {
    status: 'active',
    ...base,
    claims,
    phase: cancelled ? 'suspended' : licensePhase(claims.periodEnd, now),
    daysLeft: daysUntil(claims.periodEnd, now),
    lastRefreshAt: getSetting(K.lastRefresh),
    clockRollback: rollback,
  };
}

/** Chặn tính năng không có trong gói — kiểm ở main (giao diện chỉ để ẩn/disable cho dễ hiểu). */
export function requireFeature(key: keyof PlanFeatures, message: string): void {
  const s = getLicenseState();
  if (s.status !== 'active' || !s.claims.features[key]) throw new Error(message);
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

export async function activate(code: string, url?: string): Promise<LicenseState> {
  const server = (url?.trim() || serverUrl()).replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/.test(server)) throw new Error('Địa chỉ máy chủ không hợp lệ (vd: https://pos.tenmien.vn)');
  if (!code.trim()) throw new Error('Nhập mã kích hoạt');
  const { status, data } = await post(`${server}/pos/activate`, { code: code.trim(), ...deviceInfo() });
  if (status !== 200) throw new Error(String(data['error'] ?? `Kích hoạt thất bại (${status})`));
  store(data as unknown as LicenseResponse);
  setSetting(K.serverUrl, server);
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

/** Gọi API /pos/billing* bằng license của máy này. */
async function billingRequest(method: 'GET' | 'POST', path: string, body?: unknown): Promise<PosBilling> {
  const token = getSetting(K.token);
  if (!token) throw new Error('Máy chưa kích hoạt');
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-device-id': getDeviceId() },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ — cần Internet để gia hạn.');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 403) setSetting(K.revoked, '1');
  if (!res.ok) throw new Error(String(data['error'] ?? `Lỗi máy chủ (${res.status})`));
  return data as unknown as PosBilling;
}

export function getBilling(): Promise<PosBilling> {
  return billingRequest('GET', '/pos/billing');
}

export function renew(opts: { planCode?: string; billingCycle?: 'monthly' | 'semiannual' | 'yearly' } = {}): Promise<PosBilling> {
  return billingRequest('POST', '/pos/billing/renew', opts);
}

const AUTO_REFRESH_MS = 6 * 60 * 60_000;

/** Làm mới ngầm lúc mở app và mỗi 6 giờ; lỗi mạng thì bỏ qua (offline-first). */
export function startLicenseAutoRefresh(): void {
  const run = () =>
    void refreshLicense().catch((err: Error) => {
      console.warn('[license] làm mới thất bại (giữ license cũ):', err.message);
    });
  setTimeout(run, 5_000);
  setInterval(run, AUTO_REFRESH_MS);
}
