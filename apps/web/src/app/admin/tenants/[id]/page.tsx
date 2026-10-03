import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Badge, Card, PageHeader } from '@pos/ui';
import { backend, BackendError } from '@/lib/backend';
import { CYCLE_LABEL, TENANT_STATUS, type Tenant } from '@/lib/types';
import { EditTenantForm } from './EditTenantForm';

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
  const status = TENANT_STATUS[tenant.status];

  return (
    <div className="page">
      <Link href="/admin/tenants" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        <ArrowLeft size={15} /> Danh sách cửa hàng
      </Link>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            {tenant.name} <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        subtitle={<span className="mono">{tenant.code}</span>}
      />

      <div className="detail-grid">
        <Card title="Thông tin cửa hàng">
          <EditTenantForm tenant={tenant} justCreated={created === '1'} />
        </Card>

        <div className="stack" style={{ gap: 20 }}>
          <Card title="Gói cước">
            {tenant.planName ? (
              <dl className="kv">
                <dt>Gói</dt>
                <dd>{tenant.planName}</dd>
                <dt>Chu kỳ</dt>
                <dd>{tenant.billingCycle ? CYCLE_LABEL[tenant.billingCycle] : '—'}</dd>
                <dt>Hết hạn</dt>
                <dd>{tenant.periodEnd ? dateTime.format(new Date(tenant.periodEnd)) : '—'}</dd>
              </dl>
            ) : (
              <p className="muted" style={{ fontSize: 13.5 }}>
                Chưa đăng ký gói. Đăng ký gói & thu tiền sẽ có ở bước E (hoá đơn + VietQR).
              </p>
            )}
          </Card>
          <Card title="Máy POS đã kích hoạt">
            <p style={{ fontSize: 28, fontWeight: 700 }}>{tenant.posCount}</p>
            <p className="muted" style={{ fontSize: 13.5 }}>
              Cấp mã kích hoạt cho máy desktop sẽ có ở bước D1.
            </p>
          </Card>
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
