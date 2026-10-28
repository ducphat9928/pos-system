import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, PageHeader } from '@pos/ui';
import { backend, BackendError } from '@/lib/backend';
import { formatVnd } from '@pos/ui/utils';
import {
  CYCLE_LABEL,
  INVOICE_STATUS,
  TENANT_STATUS,
  type ActivationCodeInfo,
  type CloudData,
  type Device,
  type DeviceModel,
  type Invoice,
  type OwnerAccount,
  type Plan,
  type PosInstallation,
  type ShopBankBilling,
  type ShopBankEvent,
  type ShopBankWebhook,
  type SupplyMove,
  type Tenant,
} from '@/lib/types';
import { BankUsageCard } from './BankUsageCard';
import { BankWebhookCard } from './BankWebhookCard';
import { CloudDataCard } from './CloudDataCard';
import { EditTenantForm } from './EditTenantForm';
import { EmergencyUnlockButton } from './EmergencyUnlockButton';
import { OwnerAccountsCard } from './OwnerAccountsCard';
import { PosDevicesCard } from './PosDevicesCard';
import { SubscribeButton } from './SubscribeButton';
import { TenantDevicesCard } from './TenantDevicesCard';
import { BackLink } from '../../BackLink';

export const metadata: Metadata = { title: 'Chi tiết cửa hàng' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export default async function TenantDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  let tenant: Tenant;
  try {
    tenant = await backend<Tenant>(`/admin/tenants/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const [installations, codes, plans, invoices, bankWebhook, bankEvents, bankBilling, devices, stock, models, cloud, owners, supplies] = await Promise.all([
    backend<PosInstallation[]>(`/admin/tenants/${tenant.id}/installations`),
    backend<ActivationCodeInfo[]>(`/admin/tenants/${tenant.id}/activation-codes`),
    backend<Plan[]>('/admin/plans'),
    backend<Invoice[]>(`/admin/invoices?tenantId=${tenant.id}&limit=5`),
    backend<ShopBankWebhook>(`/admin/tenants/${tenant.id}/bank-webhook`),
    backend<ShopBankEvent[]>(`/admin/tenants/${tenant.id}/bank-events`),
    backend<ShopBankBilling>(`/admin/tenants/${tenant.id}/bank-billing`),
    backend<Device[]>(`/admin/devices?tenantId=${tenant.id}`),
    backend<Device[]>('/admin/devices?status=in_stock&limit=500'),
    backend<DeviceModel[]>('/admin/device-models'),
    backend<CloudData>(`/admin/tenants/${tenant.id}/cloud-data`),
    backend<OwnerAccount[]>(`/admin/tenants/${tenant.id}/owners`),
    backend<SupplyMove[]>(`/admin/supplies/moves?tenantId=${tenant.id}&limit=20`),
  ]);
  const portalUrl = `${(process.env['PUBLIC_WEB_URL'] || 'http://localhost:3000').replace(/\/+$/, '')}/portal`;
  const plan = plans.find((p) => p.code === tenant.planCode);
  const status = TENANT_STATUS[tenant.status];

  return (
    <div className="page">
      <BackLink href="/admin/tenants">Cửa hàng</BackLink>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            {tenant.name} <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        subtitle={<span className="mono">{tenant.code}</span>}
        actions={
          tenant.status !== 'cancelled' &&
          tenant.status !== 'lead' && (
            <EmergencyUnlockButton tenantId={tenant.id} locked={['soft_locked', 'suspended', 'archived'].includes(tenant.status)} />
          )
        }
      />

      <div className="detail-grid">
        <div className="stack" style={{ gap: 20, minWidth: 0 }}>
          <Card title="Thông tin cửa hàng">
            <EditTenantForm tenant={tenant} justCreated={created === '1'} plans={plans} models={models} />
          </Card>
          {(bankWebhook.configured || bankBilling.mode || bankEvents.length > 0) && <BankUsageCard tenantId={tenant.id} billing={bankBilling} />}
        </div>

        <div className="stack" style={{ gap: 20 }}>
          <Card
            title="Gói cước"
            actions={
              tenant.status !== 'cancelled' && (
                <SubscribeButton
                  tenantId={tenant.id}
                  plans={plans}
                  currentPlanCode={tenant.planCode}
                  preferredPlanId={tenant.preferredPlanId}
                  defaultCycle={tenant.hardwareQuote?.cycle}
                  hasPaidPeriod={tenant.status === 'active'}
                />
              )
            }
          >
            {tenant.planName ? (
              <dl className="kv">
                <dt>Gói</dt>
                <dd>
                  {tenant.planName}
                  {tenant.status === 'trial' && ' (dùng thử)'}
                </dd>
                <dt>Chu kỳ</dt>
                <dd>{tenant.billingCycle ? CYCLE_LABEL[tenant.billingCycle] : '—'}</dd>
                <dt>Hết hạn</dt>
                <dd>{tenant.periodEnd ? dateTime.format(new Date(tenant.periodEnd)) : '—'}</dd>
              </dl>
            ) : (
              <p className="muted" style={{ fontSize: 13.5 }}>
                Chưa đăng ký gói. Lần kích hoạt máy đầu tiên sẽ tự tạo dùng thử 7 ngày.
              </p>
            )}
            {invoices.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <span className="ui-field__label">Hoá đơn gần đây</span>
                <ul className="invoice-mini">
                  {invoices.slice(0, 5).map((i) => (
                    <li key={i.id}>
                      <Link href={`/admin/invoices/${i.id}`} className="mono">
                        {i.code}
                      </Link>
                      <span className="num">{formatVnd(i.total)}đ</span>
                      <Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <PosDevicesCard tenantId={tenant.id} maxDevices={plan?.limits.maxPosDevices ?? null} installations={installations} codes={codes} />
          <TenantDevicesCard tenantId={tenant.id} devices={devices} stock={stock} models={models} supplies={supplies} />
          <BankWebhookCard tenantId={tenant.id} webhook={bankWebhook} events={bankEvents} billing={bankBilling} planAllows={!!plan?.features.bankWebhook} />
          <OwnerAccountsCard tenantId={tenant.id} owners={owners} portalUrl={portalUrl} />
          <CloudDataCard tenantId={tenant.id} data={cloud} />
          <Card title="Hệ thống">
            <dl className="kv">
              <dt>Tạo lúc</dt>
              <dd>{dateTime.format(new Date(tenant.createdAt))}</dd>
              <dt>Cập nhật</dt>
              <dd>{dateTime.format(new Date(tenant.updatedAt))}</dd>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
