'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BarChart3, Building2, CalendarOff, Landmark, FileText, Inbox, LayoutDashboard, LifeBuoy, LogOut, MessageSquare, Package, Plug, Printer, Scale, Store, Users, type LucideIcon } from 'lucide-react';
import { BRAND } from '@pos/shared-types';
import { BrandMark, Button, cx } from '@pos/ui';
import type { AdminUser } from '@/lib/types';
import { ChangePasswordButton } from '@/components/ChangePasswordButton';
import { adminNavBadges, logout } from '../actions';

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/admin/overview', label: 'Tổng quan', icon: LayoutDashboard },
  { href: '/admin/leads', label: 'Khách đăng ký', icon: Inbox },
  { href: '/admin/incidents', label: 'Sự cố', icon: LifeBuoy },
  { href: '/admin/tenants', label: 'Cửa hàng', icon: Store },
  { href: '/admin/devices', label: 'Thiết bị', icon: Printer },
  { href: '/admin/invoices', label: 'Hoá đơn', icon: FileText },
  { href: '/admin/reconcile', label: 'Đối soát', icon: Scale },
  { href: '/admin/payment-stats', label: 'Thống kê thanh toán', icon: Landmark },
  { href: '/admin/bank-usage', label: 'Thống kê lượt loa', icon: BarChart3 },
  { href: '/admin/notifications', label: 'Tin nhắn', icon: MessageSquare },
  { href: '/admin/plans', label: 'Gói cước', icon: Package },
  { href: '/admin/holidays', label: 'Kỳ nghỉ', icon: CalendarOff },
  { href: '/admin/users', label: 'Tài khoản', icon: Users },
  { href: '/admin/integrations', label: 'Tích hợp', icon: Plug },
  { href: '/admin/profile', label: 'Hồ sơ nhà cung cấp', icon: Building2 },
];

export type NavBadges = Record<string, number>;

/** Kiểm tra lại mỗi phút để chấm đỏ tự hiện khi có khách/sự cố mới, hoá đơn chờ thanh toán. */
const BADGE_POLL_MS = 60_000;

const ROLE_LABEL = { super_admin: 'Quản trị', technician: 'Kỹ thuật viên' } as const;

export function AdminSidebar({ user, badges: initialBadges }: { user: AdminUser; badges: NavBadges }) {
  const pathname = usePathname();
  const [badges, setBadges] = useState(initialBadges);
  useEffect(() => setBadges(initialBadges), [initialBadges]);
  useEffect(() => {
    let alive = true;
    const refresh = () => adminNavBadges().then((b) => alive && setBadges(b), () => {});
    refresh();
    const timer = setInterval(refresh, BADGE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pathname]);
  return (
    <nav className="sidebar">
      <div className="sidebar__brand">
        <BrandMark size={36} />
        <div>
          <div className="sidebar__title">{BRAND.name}</div>
          <div className="sidebar__sub">Quản lý hệ thống</div>
        </div>
      </div>
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} className={cx('sidebar__item', pathname.startsWith(href) && 'sidebar__item--active')}>
          <Icon size={19} />
          {label}
          {(badges[href] ?? 0) > 0 && <span className="sidebar__dot" title={`${badges[href]} mục cần xử lý`} aria-label={`${badges[href]} mục cần xử lý`} />}
        </Link>
      ))}
      <div className="sidebar__foot">
        <b>{user.name}</b>
        <span>
          {user.email} · {ROLE_LABEL[user.role]}
        </span>
        <ChangePasswordButton className="sidebar__logout" />
        <form action={logout}>
          <Button type="submit" variant="ghost" size="sm" icon={LogOut} className="sidebar__logout">
            Đăng xuất
          </Button>
        </form>
      </div>
    </nav>
  );
}
