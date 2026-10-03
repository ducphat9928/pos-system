import type { Metadata } from 'next';
import { Card, PageHeader } from '@pos/ui';
import { PasswordForm } from './PasswordForm';

export const metadata: Metadata = { title: 'Đổi mật khẩu' };

export default function PasswordPage() {
  return (
    <div style={{ maxWidth: 480 }}>
      <PageHeader title="Đổi mật khẩu" subtitle="Tối thiểu 8 ký tự" />
      <Card>
        <PasswordForm />
      </Card>
    </div>
  );
}
