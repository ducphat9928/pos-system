import type { Metadata } from 'next';
import { Cpu } from 'lucide-react';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Đăng nhập' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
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
        <LoginForm expired={expired === '1'} />
      </div>
    </main>
  );
}
