'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BackendError, type ActionResult } from '@/lib/backend';
import { OWNER_COOKIE, portalBackend } from '@/lib/portal';

export async function portalLogin(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const email = String(form.get('email') ?? '');
  let mustChange = false;
  try {
    const r = await portalBackend<{ token: string; user: { mustChangePassword: boolean } }>('/portal/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password: String(form.get('password') ?? '') },
    });
    mustChange = r.user.mustChangePassword;
    (await cookies()).set(OWNER_COOKIE, r.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/portal',
      maxAge: 12 * 60 * 60,
    });
  } catch (err) {
    if (err instanceof BackendError) return { ok: false, error: err.status === 400 ? 'Nhập email và mật khẩu hợp lệ' : err.message, values: { email } };
    throw err;
  }
  redirect(mustChange ? '/portal/password' : '/portal');
}

export async function portalLogout(): Promise<void> {
  (await cookies()).delete({ name: OWNER_COOKIE, path: '/portal' });
  redirect('/portal/login');
}

export async function changeOwnerPassword(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const current = String(form.get('current') ?? '');
  const next = String(form.get('next') ?? '');
  if (next !== String(form.get('confirm') ?? '')) return { ok: false, error: 'Hai lần nhập mật khẩu mới không khớp' };
  try {
    await portalBackend('/portal/password', { method: 'POST', body: { current, next } });
  } catch (err) {
    if (err instanceof BackendError) return { ok: false, error: err.issues?.[0]?.message ?? err.message };
    throw err;
  }
  return { ok: true, message: 'Đã đổi mật khẩu' };
}
