import type { Metadata } from 'next';
import { Card, PageHeader, Stack } from '@pos/ui';
import { ZaloLinkCard, ZaloNotice } from '@/components/ZaloButtons';
import { getOwnerToken } from '@/lib/portal';
import { zaloApps, zaloCall, type ZaloLink } from '@/lib/zalo';
import { PasswordForm } from './PasswordForm';

export const metadata: Metadata = { title: 'Đổi mật khẩu' };

type Params = { zalo_error?: string; zalo_linked?: string; zalo_unlinked?: string };

export default async function PasswordPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const link = (await zaloApps()).portal ? await zaloCall<ZaloLink>('/auth/zalo/link?app=portal', { token: await getOwnerToken() }).catch(() => null) : null;
  return (
    <div style={{ maxWidth: 480 }}>
      <PageHeader title="Đăng nhập & bảo mật" subtitle="Đổi mật khẩu (tối thiểu 8 ký tự), liên kết Zalo" />
      <Stack gap={16}>
        <ZaloNotice params={params} />
        <Card title="Đổi mật khẩu">
          <PasswordForm />
        </Card>
        {link && <ZaloLinkCard app="portal" link={link} next="/portal/password" />}
      </Stack>
    </div>
  );
}
