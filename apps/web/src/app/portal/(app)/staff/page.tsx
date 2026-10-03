import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import { StaffManager, type StaffAccount } from './StaffManager';

export const metadata: Metadata = { title: 'Nhân viên' };

export default async function StaffPage() {
  const staff = await portalBackend<StaffAccount[]>('/portal/staff');
  const webUrl = (process.env['PUBLIC_WEB_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Nhân viên"
        subtitle="Tài khoản thu ngân đăng nhập app bán hàng trên điện thoại / máy POS — không xem được doanh thu, hoá đơn cước"
      />
      <StaffManager staff={staff} appUrl={`${webUrl}/app/`} />
    </div>
  );
}
