import type { Metadata } from 'next';
import { PortalLoginForm } from './PortalLoginForm';
import { StoreLogo } from '../StoreLogo';

export const metadata: Metadata = { title: 'Cổng chủ cửa hàng' };

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
  return (
    <main className="login">
      <div className="login__card">
        <div className="login__head">
          <StoreLogo />
          <h1>Cổng chủ cửa hàng</h1>
          <p className="muted">Xem doanh thu, gói cước, hoá đơn & thiết bị của shop</p>
        </div>
        <PortalLoginForm expired={expired === '1'} />
      </div>
    </main>
  );
}
