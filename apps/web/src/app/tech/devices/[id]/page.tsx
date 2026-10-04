import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card } from '@pos/ui';
import { backend, BackendError } from '@/lib/backend';
import { PhotoStrip } from '@/components/DevicePhotos';
import { DEVICE_EVENT, DEVICE_STATUS, DEVICE_TYPE, type Device, type DeviceDetail } from '@/lib/types';
import { TechActions } from './TechActions';
import { EditSerialButton } from '@/app/admin/devices/DeviceControls';
import { SerialText } from '@/components/SerialText';

export const metadata: Metadata = { title: 'Thiết bị' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function TechDevicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let d: DeviceDetail;
  try {
    d = await backend<DeviceDetail>(`/admin/devices/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const stock = d.status === 'installed' ? await backend<Device[]>('/admin/devices?status=in_stock&limit=200') : [];
  const st = DEVICE_STATUS[d.status];
  const inWarranty = !!d.warrantyUntil && Date.parse(d.warrantyUntil) > Date.now();

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Link href="/tech" className="muted" style={{ fontSize: 13, textDecoration: 'none' }}>
        ← Tìm máy khác
      </Link>
      <div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <h1 className="mono tech__serial">
            <SerialText serial={d.serial} />
          </h1>
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
        <div className="muted">
          {d.brand} {d.model} · {DEVICE_TYPE[d.type]}
        </div>
      </div>

      <dl className="kv">
        <dt>Cửa hàng</dt>
        <dd>{d.tenantName ?? '— (trong kho)'}</dd>
        {d.ownership === 'loan' && (
          <>
            <dt>Cho mượn thay</dt>
            <dd className="mono">{d.loanForSerial}</dd>
          </>
        )}
        {d.loanDeviceSerial && (
          <>
            <dt>Shop đang mượn</dt>
            <dd className="mono">{d.loanDeviceSerial}</dd>
          </>
        )}
        <dt>Bảo hành</dt>
        <dd>
          {d.warrantyUntil ? (
            <>
              đến {date.format(new Date(d.warrantyUntil))} <Badge tone={inWarranty ? 'success' : 'warning'}>{inWarranty ? 'Còn hạn' : 'Hết hạn'}</Badge>
            </>
          ) : (
            '—'
          )}
        </dd>
        {d.repairSince && (
          <>
            <dt>Đang sửa từ</dt>
            <dd>{dateTime.format(new Date(d.repairSince))}</dd>
          </>
        )}
      </dl>

      <EditSerialButton device={d} block />
      <TechActions device={d} stock={stock.filter((s) => s.id !== d.id)} />

      <Card title={`Nhật ký · ${d.events.length}`}>
        <ol className="timeline">
          {d.events.map((e) => (
            <li key={e.id}>
              <div className="timeline__head">
                <b>{DEVICE_EVENT[e.type] ?? e.type}</b>
                <span className="muted timeline__time">{dateTime.format(new Date(e.createdAt))}</span>
              </div>
              {e.note && <div>{e.note}</div>}
              <PhotoStrip deviceId={d.id} photos={e.photos ?? []} />
              {(e.tenantName || e.actorName) && (
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {[e.tenantName, e.actorName].filter(Boolean).join(' · ')}
                </div>
              )}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
