'use server';

import { redirect } from 'next/navigation';
import { getToken } from '@/lib/backend';
import { getOwnerToken } from '@/lib/portal';
import { LOGIN_PAGE, WEB_URL, zaloCall, type WebZaloApp } from '@/lib/zalo';

const sessionToken = (app: WebZaloApp) => (app === 'portal' ? getOwnerToken() : getToken());

function doneUrl(app: WebZaloApp, next?: string): string {
  const u = new URL(`${WEB_URL}/auth/zalo/done`);
  u.searchParams.set('app', app);
  if (next) u.searchParams.set('next', next);
  return u.toString();
}

/** Nút "Đăng nhập bằng Zalo": xin đường dẫn cấp quyền của Zalo rồi chuyển trình duyệt sang đó. */
export async function startZaloLogin(app: WebZaloApp): Promise<void> {
  let url: string;
  try {
    url = (await zaloCall<{ url: string }>('/auth/zalo/start', { method: 'POST', body: { app, returnTo: doneUrl(app) } })).url;
  } catch (err) {
    redirect(`${LOGIN_PAGE[app]}?zalo_error=${encodeURIComponent((err as Error).message)}`);
  }
  redirect(url);
}

/** Nút "Liên kết Zalo" khi đang đăng nhập: xong quay lại trang `next`. */
export async function startZaloLink(app: WebZaloApp, next: string): Promise<void> {
  let url: string;
  try {
    url = (await zaloCall<{ url: string }>('/auth/zalo/start', { method: 'POST', token: await sessionToken(app), body: { app, returnTo: doneUrl(app, next) } })).url;
  } catch (err) {
    redirect(`${next}?zalo_error=${encodeURIComponent((err as Error).message)}`);
  }
  redirect(url);
}

export async function unlinkZalo(app: WebZaloApp, next: string): Promise<void> {
  await zaloCall(`/auth/zalo/link?app=${app}`, { method: 'DELETE', token: await sessionToken(app) }).catch(() => undefined);
  redirect(`${next}?zalo_unlinked=1`);
}
