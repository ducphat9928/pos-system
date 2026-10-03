'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown, Cpu, Menu, Smartphone, Store, X } from 'lucide-react';
import { TABS } from './tabs';

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
    setLoginOpen(false);
  }, [pathname]);

  return (
    <header className="site-header">
      <div className="site-topbar">
        <div className="site-container site-topbar__inner">
          <Link href="/" className="site-brand" aria-label="Trang chủ">
            <span className="site-brand__logo">
              <Cpu size={20} />
            </span>
            <span className="site-brand__name">
              POS<b>Linh kiện</b>
            </span>
          </Link>

          <div className="site-topbar__actions">
            <div className="site-login">
              <button type="button" className="site-btn site-btn--outline" onClick={() => setLoginOpen((v) => !v)} aria-expanded={loginOpen}>
                Đăng nhập <ChevronDown size={16} />
              </button>
              {loginOpen && (
                <div className="site-login__menu" role="menu">
                  <Link href="/portal/login" role="menuitem">
                    <Store size={18} />
                    <span>
                      <b>Cổng chủ cửa hàng</b>
                      <small>Doanh thu, nhân viên, gói cước</small>
                    </span>
                  </Link>
                  <a href="/app/" role="menuitem">
                    <Smartphone size={18} />
                    <span>
                      <b>Bán hàng trên điện thoại</b>
                      <small>Chủ shop & thu ngân</small>
                    </span>
                  </a>
                </div>
              )}
            </div>
            <a href="#lien-he" className="site-btn site-btn--primary">
              Dùng thử miễn phí
            </a>
            <button type="button" className="site-menu-toggle" onClick={() => setOpen((v) => !v)} aria-label="Mở menu">
              {open ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </div>

      <nav className={open ? 'site-tabs site-tabs--open' : 'site-tabs'} aria-label="Giới thiệu">
        <div className="site-container site-tabs__inner">
          {TABS.map((t) => {
            const active = t.href === '/' ? pathname === '/' : pathname.startsWith(t.href);
            return (
              <Link key={t.href} href={t.href} className={active ? 'site-tab site-tab--active' : 'site-tab'}>
                {t.label}
              </Link>
            );
          })}
          {/* Điện thoại: đăng nhập + dùng thử nằm trong menu */}
          <div className="site-tabs__extra">
            <Link href="/portal/login">Đăng nhập cổng chủ cửa hàng</Link>
            <a href="/app/">Bán hàng trên điện thoại</a>
            <a href="#lien-he" className="site-btn site-btn--primary site-btn--block" onClick={() => setOpen(false)}>
              Dùng thử miễn phí
            </a>
          </div>
        </div>
      </nav>
    </header>
  );
}
