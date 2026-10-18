import { cookies } from 'next/headers';
import { TOKEN_COOKIE } from '@/lib/backend';
import { OWNER_COOKIE } from '@/lib/portal';
import { LOGIN_PAGE, WEB_URL, zaloCall, type WebZaloApp } from '@/lib/zalo';

const APPS: WebZaloApp[] = ['admin', 'portal', 'tech'];

/** Chỉ cho quay về đường dẫn nội bộ (chống chuyển hướng sang trang lạ). */
const safeNext = (s: string | null) => (s && /^\/[a-z]/.test(s) && !s.startsWith('//') ? s : null);

const to = (path: string, params: Record<string, string> = {}) => {
  const u = new URL(WEB_URL + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return Response.redirect(u, 303);
};

/**
 * Zalo xong → backend chuyển về đây kèm zalo_ticket (đăng nhập) / zalo_linked / zalo_error.
 * Ticket đổi lấy token ngay ở server rồi đặt cookie httpOnly như đăng nhập bằng mật khẩu.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const app = q.get('app') as WebZaloApp;
  if (!APPS.includes(app)) return to('/login');
  const next = safeNext(q.get('next'));
  const error = q.get('zalo_error');
  if (error) return to(next ?? LOGIN_PAGE[app], { zalo_error: error });
  if (q.get('zalo_linked')) return to(next ?? '/', { zalo_linked: '1' });

  const ticket = q.get('zalo_ticket');
  if (!ticket) return to(LOGIN_PAGE[app]);
  let r: { token: string; user: { role?: string; mustChangePassword?: boolean } };
  try {
    r = await zaloCall('/auth/zalo/redeem', { method: 'POST', body: { ticket } });
  } catch (err) {
    return to(LOGIN_PAGE[app], { zalo_error: (err as Error).message });
  }
  const secure = process.env.NODE_ENV === 'production';
  if (app === 'portal') {
    (await cookies()).set(OWNER_COOKIE, r.token, { httpOnly: true, sameSite: 'lax', secure, path: '/portal', maxAge: 12 * 60 * 60 });
    return to(r.user.mustChangePassword ? '/portal/password' : r.user.role === 'owner' ? '/portal' : '/portal/download');
  }
  (await cookies()).set(TOKEN_COOKIE, r.token, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 12 * 60 * 60 });
  return to(r.user.role === 'technician' ? '/tech' : '/admin/overview');
}
