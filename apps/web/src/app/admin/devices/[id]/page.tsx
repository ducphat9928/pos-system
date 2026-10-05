import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, PageHeader } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend, BackendError } from '@/lib/backend';
import { DEVICE_EVENT, DEVICE_STATUS, DEVICE_TYPE, INVOICE_STATUS, type Device, type DeviceDetail } from '@/lib/types';
import { PhotoStrip, PhotoUploadButton } from '@/components/DevicePhotos';
import { DeviceActions } from './DeviceActions';
import { EditSerialButton } from '../DeviceControls';
import { SerialText } from '@/components/SerialText';

export const metadata: Metadata = { title: 'Chi tiết thiết bị' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

function eventExtra(data: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof data['price'] === 'number') parts.push(`giá ${formatVnd(data['price'])}đ`);
  if (typeof data['repairFee'] === 'number' && data['repairFee'] > 0) parts.push(`phí sửa ${formatVnd(data['repairFee'])}đ`);
  if (typeof data['invoiceCode'] === 'string') parts.push(`hoá đơn ${data['invoiceCode']}`);
  if (data['inWarranty'] === true) parts.push('còn bảo hành');
  if (data['inWarranty'] === false) parts.push('hết bảo hành');
  return parts.length ? parts.join(' · ') : null;
}

export default async function DevicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let d: DeviceDetail;
  try {
    d = await backend<DeviceDetail>(`/admin/devices/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const stock = d.status === 'installed' ? await backend<Device[]>('/admin/devices?status=in_stock&limit=500') : [];
  const st = DEVICE_STATUS[d.status];

  return (
    <div className="page">
      <Link href="/admin/devices" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        ← Thiết bị
      </Link>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            <span className="mono">
              <SerialText serial={d.serial} />
            </span>{' '}
            <Badge tone={st.tone}>{st.label}</Badge>
          </span>
        }
        subtitle={`${d.brand} ${d.model} · ${DEVICE_TYPE[d.type]}`}
        actions={
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <EditSerialButton device={d} />
            <PhotoUploadButton deviceId={d.id} />
            <DeviceActions device={d} stock={stock.filter((s) => s.id !== d.id)} />
          </div>
        }
      />
      <div className="detail-grid">
        <Card title="Thông tin">
          <dl className="kv">
            <dt>Sở hữu</dt>
            <dd>{d.ownership === 'sold' ? 'Đã bán (thuộc shop)' : d.ownership === 'loan' ? 'Cho mượn tạm' : 'Hàng trong kho'}</dd>
            <dt>Cửa hàng</dt>
            <dd>{d.tenantId ? <Link href={`/admin/tenants/${d.tenantId}`}>{d.tenantName}</Link> : '—'}</dd>
            {d.ownership === 'loan' && (
              <>
                <dt>Thay cho máy</dt>
                <dd>
                  <Link href={`/admin/devices/${d.loanForId}`} className="mono">
                    {d.loanForSerial}
                  </Link>
                </dd>
              </>
            )}
            {d.loanDeviceId && (
              <>
                <dt>Shop đang mượn</dt>
                <dd>
                  <Link href={`/admin/devices/${d.loanDeviceId}`} className="mono">
                    {d.loanDeviceSerial}
                  </Link>
                </dd>
              </>
            )}
            <dt>Giá nhập</dt>
            <dd>{formatVnd(d.costPrice)}đ</dd>
            {d.soldPrice !== null && (
              <>
                <dt>Giá bán</dt>
                <dd>{formatVnd(d.soldPrice)}đ</dd>
              </>
            )}
            {d.invoiceId && (
              <>
                <dt>Hoá đơn</dt>
                <dd>
                  <Link href={`/admin/invoices/${d.invoiceId}`} className="mono">
                    {d.invoiceCode}
                  </Link>{' '}
                  {d.invoiceStatus && <Badge tone={INVOICE_STATUS[d.invoiceStatus].tone}>{INVOICE_STATUS[d.invoiceStatus].label}</Badge>}
                </dd>
              </>
            )}
            <dt>Ngày bán</dt>
            <dd>{d.soldAt ? date.format(new Date(d.soldAt)) : '—'}</dd>
            <dt>Bảo hành đến</dt>
            <dd>{d.warrantyUntil ? date.format(new Date(d.warrantyUntil)) : '—'}</dd>
            {d.repairSince && (
              <>
                <dt>Đang sửa từ</dt>
                <dd>{dateTime.format(new Date(d.repairSince))}</dd>
              </>
            )}
          </dl>
        </Card>
        <Card title={`Nhật ký · ${d.events.length}`}>
          <ol className="timeline">
            {d.events.map((e) => {
              const extra = eventExtra(e.data);
              return (
                <li key={e.id}>
                  <div className="timeline__head">
                    <b>{DEVICE_EVENT[e.type] ?? e.type}</b>
                    {e.tenantName && <span className="muted"> · {e.tenantName}</span>}
                    <span className="muted timeline__time">{dateTime.format(new Date(e.createdAt))}</span>
                  </div>
                  {e.note && <div>{e.note}</div>}
                  <PhotoStrip deviceId={d.id} photos={e.photos ?? []} />
                  {(extra || e.actorName) && (
                    <div className="muted" style={{ fontSize: 12.5 }}>
                      {[extra, e.actorName].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      </div>
    </div>
  );
}
