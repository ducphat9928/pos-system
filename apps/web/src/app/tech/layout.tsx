import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Wrench } from 'lucide-react';
import { backend, getToken } from '@/lib/backend';
import type { AdminUser } from '@/lib/types';
import { ChangePasswordButton } from '@/components/ChangePasswordButton';
import { LogoutButton } from './LogoutButton';

export const metadata: Metadata = { title: { default: 'Kỹ thuật', template: '%s · Kỹ thuật' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

/** Giao diện kỹ thuật viên trên điện thoại: tra máy theo serial, nhận / trả bảo hành, chụp ảnh lắp đặt. */
export default async function TechLayout({ children }: { children: ReactNode }) {
  if (!(await getToken())) redirect('/login');
  const me = await backend<AdminUser>('/admin/auth/me');
  return (
    <div className="portal tech">
      <header className="portal__bar">
        <Link href="/tech" className="portal__brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <Wrench size={20} />
          <span className="portal__shop">Kỹ thuật</span>
        </Link>
        <span className="muted tech__user">{me.name}</span>
        <ChangePasswordButton />
        {me.role === 'super_admin' && (
          <Link href="/admin/devices" className="muted" style={{ fontSize: 13 }}>
            Admin
          </Link>
        )}
        <LogoutButton />
      </header>
      <main className="tech__main">{children}</main>
    </div>
  );
}
