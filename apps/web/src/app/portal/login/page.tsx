import type { Metadata } from 'next';
import { Alert, BrandMark } from '@pos/ui';
import { ZaloLoginButton } from '@/components/ZaloButtons';
import { zaloApps } from '@/lib/zalo';
import { PortalLoginForm } from './PortalLoginForm';

export const metadata: Metadata = { title: 'Cổng chủ cửa hàng' };

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ expired?: string; zalo_error?: string }> }) {
  const { expired, zalo_error } = await searchParams;
  const zalo = await zaloApps();
  return (
    <main className="login">
      <div className="login__card">
        <div className="login__head">
          <BrandMark size={48} />
          <h1>Cổng chủ cửa hàng</h1>
          <p className="muted">Chủ shop: doanh thu, gói cước, nhân viên. Thu ngân: tải app bán hàng</p>
        </div>
        {zalo_error && <Alert className="login__zalo-error">{zalo_error}</Alert>}
        <PortalLoginForm expired={expired === '1'} />
        {zalo.portal && (
          <div className="login__alt">
            <div className="login__or">hoặc</div>
            <ZaloLoginButton app="portal" />
          </div>
        )}
      </div>
    </main>
  );
}
