import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Badge, PageHeader, TableWrap } from '@pos/ui';
import { backend, backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { DEVICE_STATUS, DEVICE_TYPE, type Device, type DeviceModel, type DeviceStatus, type Tenant } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from '../tenants/ClickableRow';
import { DeviceFilters, SellDevicesButton, StockDevicesButton } from './DeviceControls';
import { ModelsLink } from './ModelsLink';
import { SerialText } from '@/components/SerialText';

export const metadata: Metadata = { title: 'Thiết bị' };

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });
const fmt = (iso: string | null) => (iso ? date.format(new Date(iso)) : '—');

function warrantyCell(d: Device) {
  if (d.ownership !== 'sold' || !d.warrantyUntil) return <span className="muted">—</span>;
  const days = Math.ceil((Date.parse(d.warrantyUntil) - Date.now()) / 86_400_000);
  if (days < 0) return <span className="muted">Hết BH {fmt(d.warrantyUntil)}</span>;
  return <span className={days <= 30 ? 'text-danger' : undefined}>{fmt(d.warrantyUntil)}</span>;
}

export default async function DevicesPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string; page?: string }> }) {
  const { status = '', search = '', page } = await searchParams;
  const qs = new URLSearchParams();
  if (status in DEVICE_STATUS) qs.set('status', status);
  if (search) qs.set('search', search);
  const pg = await paging(page);
  const [{ data: devices, total }, models, stock, alerts, tenants] = await Promise.all([
    backendList<Device[]>(`/admin/devices?${qs}&${pg.query}`),
    backend<DeviceModel[]>('/admin/device-models'),
    backend<Device[]>('/admin/devices?status=in_stock&limit=500'),
    backend<{ longRepairs: Device[]; warrantyEnding: Device[] }>('/admin/devices/alerts'),
    backend<Tenant[]>('/admin/tenants?limit=500'),
  ]);
  const sellable = tenants.filter((t) => t.status !== 'cancelled').map((t) => ({ id: t.id, name: t.name, code: t.code }));

  return (
    <div className="page">
      <PageHeader
        title="Thiết bị"
        subtitle={`${stock.length} máy trong kho · bán đứt, bảo hành theo mẫu máy`}
        actions={
          <div className="row" style={{ gap: 8 }}>
            <ModelsLink />
            <StockDevicesButton models={models} />
            <SellDevicesButton stock={stock} models={models} tenants={sellable} />
          </div>
        }
      />

      {(alerts.longRepairs.length > 0 || alerts.warrantyEnding.length > 0) && (
        <div className="stack mb" style={{ gap: 8 }}>
          {alerts.longRepairs.length > 0 && (
            <Alert tone="danger">
              <b>{alerts.longRepairs.length} máy đang bảo hành quá 7 ngày:</b>{' '}
              {alerts.longRepairs.map((d, i) => (
                <span key={d.id}>
                  {i > 0 && ', '}
                  <Link href={`/admin/devices/${d.id}`} className="mono">
                    <SerialText serial={d.serial} />
                  </Link>{' '}
                  ({d.tenantName}, từ {fmt(d.repairSince)})
                </span>
              ))}
            </Alert>
          )}
          {alerts.warrantyEnding.length > 0 && (
            <Alert tone="warning">
              <b>{alerts.warrantyEnding.length} máy hết bảo hành trong 30 ngày:</b>{' '}
              {alerts.warrantyEnding.map((d, i) => (
                <span key={d.id}>
                  {i > 0 && ', '}
                  <Link href={`/admin/devices/${d.id}`} className="mono">
                    <SerialText serial={d.serial} />
                  </Link>{' '}
                  ({d.tenantName}, {fmt(d.warrantyUntil)})
                </span>
              ))}
            </Alert>
          )}
        </div>
      )}

      <DeviceFilters status={status as DeviceStatus | ''} search={search} />
      <TableWrap>
        {devices.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {status || search ? 'Không có máy phù hợp bộ lọc.' : 'Chưa có thiết bị. Tạo mẫu máy rồi bấm “Nhập kho”.'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Serial</th>
                <th>Mẫu máy</th>
                <th>Trạng thái</th>
                <th>Cửa hàng</th>
                <th>Bảo hành đến</th>
                <th>Cập nhật</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <ClickableRow key={d.id} href={`/admin/devices/${d.id}`}>
                  <td>
                    <Link href={`/admin/devices/${d.id}`} className="row-link mono" style={{ fontWeight: 600 }}>
                      <SerialText serial={d.serial} />
                    </Link>
                  </td>
                  <td>
                    {d.brand} {d.model}
                    <div className="cell-sub">{DEVICE_TYPE[d.type]}</div>
                  </td>
                  <td>
                    <Badge tone={DEVICE_STATUS[d.status].tone}>{DEVICE_STATUS[d.status].label}</Badge>
                    {d.ownership === 'loan' && (
                      <div className="cell-sub">
                        Cho mượn thay <span className="mono">{d.loanForSerial}</span>
                      </div>
                    )}
                  </td>
                  <td>
                    {d.tenantName ?? <span className="muted">—</span>}
                    {d.tenantCode && <div className="cell-sub mono">{d.tenantCode}</div>}
                  </td>
                  <td className="nowrap">{warrantyCell(d)}</td>
                  <td className="muted nowrap">{fmt(d.updatedAt)}</td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pagination page={pg.page} size={pg.size} total={total} />
    </div>
  );
}
