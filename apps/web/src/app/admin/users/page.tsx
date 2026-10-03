import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { backend } from '@/lib/backend';
import type { AdminAccount, AdminUser } from '@/lib/types';
import { UsersManager } from './UsersManager';

export const metadata: Metadata = { title: 'Tài khoản' };

export default async function UsersPage() {
  const [users, me] = await Promise.all([backend<AdminAccount[]>('/admin/users'), backend<AdminUser>('/admin/auth/me')]);
  const webUrl = process.env['PUBLIC_WEB_URL'] || 'http://localhost:3000';
  return (
    <div className="page">
      <PageHeader title="Tài khoản" subtitle="Quản trị viên và kỹ thuật viên — kỹ thuật viên chỉ dùng giao diện thiết bị trên điện thoại (/tech)" />
      <UsersManager users={users} meId={me.id} loginUrl={`${webUrl.replace(/\/+$/, '')}/login`} />
    </div>
  );
}
