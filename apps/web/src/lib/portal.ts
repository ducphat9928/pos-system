import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BackendError } from './backend';

/**
 * Gọi backend cho cổng chủ shop (/portal/*). Token chủ shop nằm ở cookie riêng — không lẫn với phiên Admin
 * (backend cũng tách audience: token chủ shop không dùng được cho /admin).
 */

export const OWNER_COOKIE = 'pos_owner_token';
const BACKEND_URL = process.env['BACKEND_URL'] ?? 'http://localhost:4000';

export async function getOwnerToken(): Promise<string | undefined> {
  return (await cookies()).get(OWNER_COOKIE)?.value;
}

export async function portalBackend<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  const token = init.auth === false ? undefined : await getOwnerToken();
  let res: Response;
  try {
    res = await fetch(BACKEND_URL + path, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...init.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
    });
  } catch {
    throw new BackendError(503, 'Không kết nối được máy chủ, thử lại sau ít phút.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; issues?: { path: string; message: string }[] };
  if (!res.ok) {
    if (res.status === 401 && init.auth !== false) redirect('/portal/login?expired=1');
    throw new BackendError(res.status, data.error ?? `Lỗi ${res.status}`, data.issues);
  }
  return data as T;
}

export interface OwnerMe {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'cashier';
  mustChangePassword: boolean;
  tenantName: string;
  tenantCode: string;
}
