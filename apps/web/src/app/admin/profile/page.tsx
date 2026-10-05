import type { Metadata } from 'next';
import { Alert, PageHeader } from '@pos/ui';
import { backend } from '@/lib/backend';
import type { ProviderProfileInput } from '../../actions';
import { ProfileForm } from './ProfileForm';

export const metadata: Metadata = { title: 'Hồ sơ nhà cung cấp' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function ProfilePage() {
  const p = await backend<Partial<Record<keyof ProviderProfileInput, string | null>> & { updatedAt?: string; updatedByName?: string | null }>('/admin/provider-profile');
  return (
    <div className="page">
      <PageHeader
        title="Hồ sơ nhà cung cấp"
        subtitle={p.updatedAt ? `Cập nhật ${dateTime.format(new Date(p.updatedAt))}${p.updatedByName ? ` · ${p.updatedByName}` : ''}` : undefined}
      />
      <div className="stack" style={{ gap: 20, maxWidth: 860 }}>
        <Alert tone="info">
          Thông tin này hiện ở: chân trang + khối “Dùng thử” của landing page, trang lỗi, form đăng ký khi gửi lỗi, mục Hỗ trợ ở Cổng chủ cửa hàng và
          phần Hỗ trợ của app bán hàng. Sửa ở đây là mọi nơi cập nhật theo.
        </Alert>
        <ProfileForm initial={p} />
      </div>
    </div>
  );
}
