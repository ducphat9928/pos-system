import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert, Badge, Card } from '@pos/ui';
import { backend } from '@/lib/backend';
import { DEVICE_STATUS, type Device } from '@/lib/types';
import { ScanBox } from './ScanBox';

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

function DeviceList({ devices, empty }: { devices: Device[]; empty: string }) {
  if (!devices.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="tech-list">
      {devices.map((d) => (
        <li key={d.id}>
          <Link href={`/tech/devices/${d.id}`}>
            <span>
              <b className="mono">{d.serial}</b>
              <span className="cell-sub">
                {d.brand} {d.model}
                {d.tenantName ? ` · ${d.tenantName}` : ''}
              </span>
            </span>
            <span className="tech-list__side">
              <Badge tone={DEVICE_STATUS[d.status].tone}>{DEVICE_STATUS[d.status].label}</Badge>
              {d.repairSince && <span className="cell-sub">từ {date.format(new Date(d.repairSince))}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function TechHome({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').trim();
  if (q) {
    const found = await backend<Device[]>(`/admin/devices?search=${encodeURIComponent(q)}&limit=20`);
    const exact = found.filter((d) => d.serial === q.toUpperCase());
    if (exact.length === 1) redirect(`/tech/devices/${exact[0]!.id}`);
    return (
      <div className="stack" style={{ gap: 16 }}>
        <ScanBox initial={q} />
        <Card title={`Kết quả cho “${q}”`}>
          <DeviceList devices={found} empty="Không tìm thấy máy nào — kiểm tra lại serial." />
        </Card>
      </div>
    );
  }

  const [repairing, alerts] = await Promise.all([
    backend<Device[]>('/admin/devices?status=repairing&limit=100'),
    backend<{ longRepairs: Device[]; warrantyEnding: Device[] }>('/admin/devices/alerts'),
  ]);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <ScanBox initial="" />
      {alerts.longRepairs.length > 0 && <Alert tone="warning">{alerts.longRepairs.length} máy bảo hành quá 7 ngày chưa trả shop.</Alert>}
      <Card title={`Đang bảo hành · ${repairing.length}`}>
        <DeviceList devices={repairing} empty="Không có máy nào đang bảo hành." />
      </Card>
      {alerts.warrantyEnding.length > 0 && (
        <Card title="Sắp hết bảo hành (30 ngày)">
          <DeviceList devices={alerts.warrantyEnding} empty="" />
        </Card>
      )}
    </div>
  );
}
