import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getOwnerToken, portalBackend, type OwnerMe } from '@/lib/portal';
import { PortalNav } from './PortalNav';

/** Mọi trang cổng chủ shop (trừ đăng nhập): chưa đăng nhập → /portal/login. Thu ngân chỉ thấy Tải app + Bảo mật. */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  if (!(await getOwnerToken())) redirect('/portal/login');
  const me = await portalBackend<OwnerMe>('/portal/me');
  return (
    <div className="portal">
      <PortalNav shopName={me.tenantName} userName={me.name} role={me.role} mustChangePassword={me.mustChangePassword} />
      <main className="portal__main">{children}</main>
    </div>
  );
}
