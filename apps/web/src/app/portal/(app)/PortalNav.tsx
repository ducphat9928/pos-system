'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, BookOpenCheck, CalendarClock, Download, KeyRound, LayoutDashboard, LifeBuoy, LogOut, Users, Wallet } from 'lucide-react';
import { Alert, BrandMark, Button, cx } from '@pos/ui';
import { portalLogout } from '../actions';

/** `cashier`: thu ngân cũng thấy (chỉ tải app + đổi mật khẩu); còn lại chỉ chủ shop. */
const NAV = [
  { href: '/portal', label: 'Tổng quan', icon: LayoutDashboard },
  { href: '/portal/reports', label: 'Doanh thu', icon: BarChart3 },
  { href: '/portal/cashbook', label: 'Thu chi', icon: BookOpenCheck },
  { href: '/portal/staff', label: 'Nhân viên', icon: Users },
  { href: '/portal/attendance', label: 'Chấm công', icon: CalendarClock },
  { href: '/portal/payroll', label: 'Lương', icon: Wallet },
  { href: '/portal/download', label: 'Tải app', icon: Download, cashier: true },
  { href: '/portal/support', label: 'Hỗ trợ', icon: LifeBuoy },
  { href: '/portal/password', label: 'Bảo mật', icon: KeyRound, cashier: true },
];

export function PortalNav({
  shopName,
  userName,
  role,
  mustChangePassword,
}: {
  shopName: string;
  userName: string;
  role: 'owner' | 'cashier';
  mustChangePassword: boolean;
}) {
  const pathname = usePathname();
  const nav = role === 'owner' ? NAV : NAV.filter((n) => n.cashier);
  return (
    <>
      <header className="portal__bar">
        <div className="portal__brand">
          <BrandMark size={36} />
          <div style={{ minWidth: 0 }}>
            <div className="portal__shop">{shopName}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {userName}
            </div>
          </div>
        </div>
        <nav className="portal__nav">
          {nav.map(({ href, label, icon: Icon }) => (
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
