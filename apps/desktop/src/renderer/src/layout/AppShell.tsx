import type { ReactNode } from 'react';
import { Cpu, type LucideIcon } from 'lucide-react';
import { cx } from '@pos/ui';
import './layout.css';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  /** Phím tắt chuyển trang, vd "Alt+1". */
  shortcut?: string;
  /** Số cần chú ý (vd đơn chờ chuyển khoản); 0/undefined thì ẩn. */
  badge?: number;
}

interface AppShellProps<T extends string> {
  nav: NavItem<T>[];
  active: T;
  onNavigate: (id: T) => void;
  shopName?: string;
  /** Dải thông báo trên cùng vùng nội dung (vd hạn gói). */
  banner?: ReactNode;
  children: ReactNode;
}

export function AppShell<T extends string>({ nav, active, onNavigate, shopName, banner, children }: AppShellProps<T>) {
  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="sidebar__brand">
          <div className="sidebar__logo">
            <Cpu size={20} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sidebar__title">POS Linh kiện</div>
            <div className="sidebar__shop" title={shopName}>
              {shopName || 'Chưa đặt tên cửa hàng'}
            </div>
          </div>
        </div>
        <div className="sidebar__nav">
          {nav.map(({ id, label, icon: Icon, shortcut, badge }) => (
            <button
              key={id}
              className={cx('sidebar__item', id === active && 'sidebar__item--active')}
              onClick={() => onNavigate(id)}
              title={shortcut ? `${label} (${shortcut})` : label}
            >
              <Icon size={19} />
              <span>{label}</span>
              {badge ? <span className="sidebar__badge">{badge}</span> : null}
              {shortcut && <span className="sidebar__kbd">{shortcut.replace('+', ' ')}</span>}
            </button>
          ))}
        </div>
      </nav>
      <main className="shell__main">
        {banner}
        <div className="shell__content">{children}</div>
      </main>
    </div>
  );
}
