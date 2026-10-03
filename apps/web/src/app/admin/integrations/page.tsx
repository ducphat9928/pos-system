import type { Metadata } from 'next';
import { Alert, Card, PageHeader, Stack } from '@pos/ui';
import { backend, getToken } from '@/lib/backend';
import type { AdminUser } from '@/lib/types';
import { zaloCall, type ZaloLink } from '@/lib/zalo';
import { ZaloLinkCard, ZaloNotice } from '@/components/ZaloButtons';
import { ZaloConfigForm, type ZaloAppConfig } from './ZaloConfigForm';

export const metadata: Metadata = { title: 'Tích hợp' };

type Params = { zalo_error?: string; zalo_linked?: string; zalo_unlinked?: string };

/** Tích hợp: cấu hình đăng nhập Zalo cho từng ứng dụng (super_admin) + liên kết Zalo của chính mình. */
export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const me = await backend<AdminUser>('/admin/auth/me');
  const link = await zaloCall<ZaloLink>('/auth/zalo/link?app=admin', { token: await getToken() }).catch(() => ({ linked: false }));
  const cfg = me.role === 'super_admin' ? await backend<{ callbackUrl: string; apps: ZaloAppConfig[] }>('/admin/integrations/zalo') : null;

  return (
    <div className="page">
      <PageHeader title="Tích hợp" subtitle="Đăng nhập bằng Zalo cho Web Admin, Cổng chủ shop, App bán hàng và Kỹ thuật viên" />
      <Stack gap={16}>
        <ZaloNotice params={params} />
        {cfg && (
          <Card
            title="Đăng nhập Zalo — cấu hình"
            description="Mỗi ứng dụng dùng một ứng dụng trên developers.zalo.me (App ID + Secret key). Bật “Đăng nhập với Zalo” và khai Callback URL bên dưới trong ứng dụng Zalo."
          >
            <Stack gap={12}>
              <Alert tone="info">
                Callback URL: <b className="mono">{cfg.callbackUrl}</b>
              </Alert>
              {cfg.apps.map((a) => (
                <ZaloConfigForm key={a.app} config={a} />
              ))}
            </Stack>
          </Card>
        )}
        <div style={{ maxWidth: 520 }}>
          <ZaloLinkCard app="admin" link={link} next="/admin/integrations" />
        </div>
      </Stack>
    </div>
  );
}
