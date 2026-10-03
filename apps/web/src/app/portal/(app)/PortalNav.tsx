'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, KeyRound, LayoutDashboard, LogOut, Users } from 'lucide-react';
import { Alert, Button, cx } from '@pos/ui';
import { portalLogout } from '../actions';
import { StoreLogo } from '../StoreLogo';

const NAV = [
  { href: '/portal', label: 'Tổng quan', icon: LayoutDashboard },
  { href: '/portal/reports', label: 'Doanh thu', icon: BarChart3 },
  { href: '/portal/staff', label: 'Nhân viên', icon: Users },
  { href: '/portal/password', label: 'Mật khẩu', icon: KeyRound },
];

export function PortalNav({ shopName, userName, mustChangePassword }: { shopName: string; userName: string; mustChangePassword: boolean }) {
  const pathname = usePathname();
  return (
    <>
      <header className="portal__bar">
        <div className="portal__brand">
          <StoreLogo size={36} />
          <div style={{ minWidth: 0 }}>
            <div className="portal__shop">{shopName}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {userName}
            </div>
          </div>
        </div>
        <nav className="portal__nav">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={cx('portal__link', pathname === href && 'portal__link--active')}>
              <Icon size={17} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <form action={portalLogout}>
          <Button type="submit" variant="ghost" size="sm" icon={LogOut}>
            Đăng xuất
          </Button>
        </form>
      </header>
      {mustChangePassword && pathname !== '/portal/password' && (
        <div className="portal__main" style={{ paddingBottom: 0 }}>
          <Alert tone="warning">
            Bạn đang dùng mật khẩu tạm. <Link href="/portal/password">Đổi mật khẩu ngay</Link> để bảo vệ tài khoản.
          </Alert>
        </div>
      )}
    </>
  );
}
