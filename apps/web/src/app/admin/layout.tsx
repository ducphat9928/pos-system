import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { backend, getToken } from '@/lib/backend';
import type { AdminUser } from '@/lib/types';
import { AdminSidebar } from './AdminSidebar';

/** Mọi trang /admin/* đều qua đây: chưa đăng nhập hoặc token hết hạn → về /login. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!(await getToken())) redirect('/login');
  const me = await backend<AdminUser>('/admin/auth/me');

  return (
    <div className="admin-shell">
      <AdminSidebar user={me} />
      <main className="admin-main">{children}</main>
    </div>
  );
}
