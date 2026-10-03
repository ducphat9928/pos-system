import type { Metadata } from 'next';
import { Cpu } from 'lucide-react';
import { Alert } from '@pos/ui';
import { ZaloLoginButton } from '@/components/ZaloButtons';
import { zaloApps } from '@/lib/zalo';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Đăng nhập' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string; zalo_error?: string }> }) {
  const { expired, zalo_error } = await searchParams;
  const zalo = await zaloApps();
  return (
    <main className="login">
      <div className="login__card">
        <div className="login__head">
          <div className="sidebar__logo" style={{ width: 48, height: 48 }}>
            <Cpu size={26} />
          </div>
          <h1>POS Admin</h1>
          <p className="muted">Quản lý cửa hàng, gói cước & thiết bị</p>
        </div>
        {zalo_error && <Alert className="login__zalo-error">{zalo_error}</Alert>}
        <LoginForm expired={expired === '1'} />
        {(zalo.admin || zalo.tech) && (
          <div className="login__alt">
            <div className="login__or">hoặc</div>
            {zalo.admin && <ZaloLoginButton app="admin" label={zalo.tech ? 'Quản trị: đăng nhập bằng Zalo' : undefined} />}
            {zalo.tech && <ZaloLoginButton app="tech" label={zalo.admin ? 'Kỹ thuật viên: đăng nhập bằng Zalo' : undefined} />}
          </div>
        )}
      </div>
    </main>
  );
}
