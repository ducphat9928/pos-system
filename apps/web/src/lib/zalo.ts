import 'server-only';
import { clientIpHeader } from './client-ip';

/**
 * Đăng nhập Zalo (bước Z2) — phía server Next. Backend lo OAuth (src/modules/zalo-login.ts);
 * web chỉ xin đường dẫn Zalo, rồi nhận ticket ở /auth/zalo/done để đổi lấy phiên đăng nhập (cookie httpOnly).
 */

export type ZaloApp = 'admin' | 'portal' | 'pos' | 'tech';
export type WebZaloApp = Exclude<ZaloApp, 'pos'>;

const BACKEND_URL = process.env['BACKEND_URL'] ?? 'http://localhost:4000';
export const WEB_URL = (process.env['PUBLIC_WEB_URL'] || 'http://localhost:3000').replace(/\/+$/, '');

/** Ứng dụng nào đang bật đăng nhập Zalo (để hiện nút). Lỗi mạng → coi như tắt. */
export async function zaloApps(): Promise<Record<ZaloApp, boolean>> {
  try {
    const r = await fetch(`${BACKEND_URL}/auth/zalo/apps`, { cache: 'no-store' });
    if (r.ok) return (await r.json()) as Record<ZaloApp, boolean>;
  } catch {
    /* backend chưa chạy */
  }
  return { admin: false, portal: false, pos: false, tech: false };
}

export async function zaloCall<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(BACKEND_URL + path, {
    method: init.method ?? 'GET',
    // Chưa đăng nhập (bắt đầu / hoàn tất đăng nhập Zalo) → kèm IP khách cho giới hạn tần suất của backend
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : await clientIpHeader()) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Lỗi ${res.status}`);
  return data as T;
}

/** Trang đăng nhập của từng ứng dụng (báo lỗi Zalo về đây). */
export const LOGIN_PAGE: Record<WebZaloApp, string> = { admin: '/login', tech: '/login', portal: '/portal/login' };

export interface ZaloLink {
  linked: boolean;
  name?: string | null;
  linkedAt?: string;
}
