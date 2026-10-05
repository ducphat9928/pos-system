/**
 * Firebase Cloud Messaging (HTTP v1): tin "data" ưu tiên cao đánh thức app Android kể cả khi đã tắt / khoá màn hình
 * → app đọc loa báo tiền (src/bank/push.ts). Miễn phí, không giới hạn số tin.
 * Cấu hình: FCM_SERVICE_ACCOUNT = đường dẫn file khoá service account (Firebase Console → Project settings →
 * Service accounts → Generate new private key) hoặc nguyên nội dung JSON. Bỏ trống = tắt.
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from '../config.js';

export interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

type FetchFn = typeof fetch;
let http: FetchFn = (...a) => fetch(...a);
/** Cho test thay HTTP (không gọi Google thật). */
export function setFcmHttp(fn: FetchFn | null): void {
  http = fn ?? ((...a) => fetch(...a));
}

/** undefined = chưa đọc cấu hình. */
let account: FcmServiceAccount | null | undefined;
let cached: { token: string; exp: number } | null = null;

/** Cho test đặt service account giả (null = tắt). */
export function setFcmAccount(a: FcmServiceAccount | null): void {
  account = a;
  cached = null;
}

function getAccount(): FcmServiceAccount | null {
  if (account !== undefined) return account;
  const raw = config.FCM_SERVICE_ACCOUNT.trim();
  account = null;
  if (raw) {
    try {
      const a = JSON.parse(raw.startsWith('{') ? raw : readFileSync(resolve(raw), 'utf8')) as FcmServiceAccount;
      if (a.project_id && a.client_email && a.private_key) account = a;
      else console.error('[fcm] FCM_SERVICE_ACCOUNT thiếu project_id / client_email / private_key');
    } catch (err) {
      console.error('[fcm] không đọc được FCM_SERVICE_ACCOUNT:', (err as Error).message);
    }
  }
  return account;
}

export const fcmConfigured = () => getAccount() !== null;

/** Access token OAuth2 từ JWT ký bằng khoá service account (giữ đến gần hết hạn, ~1 giờ). */
async function accessToken(a: FcmServiceAccount): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const tokenUri = a.token_uri ?? 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: a.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(a.private_key, 'base64url');
  const r = await http(tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!r.ok) throw new Error(`OAuth ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, exp: Date.now() + Number(j.expires_in) * 1000 };
  return j.access_token;
}

export type FcmResult = 'sent' | 'invalid_token' | 'failed';

/** Gửi tin data ưu tiên cao tới một máy. `ttlSeconds`: quá hạn chưa tới máy thì bỏ (báo tiền trễ gây nhầm). */
export async function sendFcmData(token: string, data: Record<string, string>, ttlSeconds = 120): Promise<FcmResult> {
  const a = getAccount();
  if (!a) return 'failed';
  try {
    const r = await http(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken(a)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { token, data, android: { priority: 'high', ttl: `${ttlSeconds}s` } } }),
    });
    if (r.ok) return 'sent';
    const body = await r.text();
    // Máy gỡ app / token cũ → bỏ token
    if (r.status === 404 || body.includes('UNREGISTERED')) return 'invalid_token';
    if (r.status === 401) cached = null;
    console.warn('[fcm] gửi lỗi', r.status, body.slice(0, 200));
    return 'failed';
  } catch (err) {
    console.warn('[fcm] gửi lỗi:', (err as Error).message);
    return 'failed';
  }
}
