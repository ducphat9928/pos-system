'use client';

import Link from 'next/link';
import { Printer } from 'lucide-react';
import { Badge, Card } from '@pos/ui';
import { DEVICE_STATUS, type Device, type DeviceModel } from '@/lib/types';
import { SellDevicesButton } from '../../devices/DeviceControls';

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

/** Thiết bị shop đã mua / đang mượn + nút bán máy cho shop này. */
export function TenantDevicesCard({ tenantId, devices, stock, models }: { tenantId: string; devices: Device[]; stock: Device[]; models: DeviceModel[] }) {
  return (
    <Card
      title={
        <span className="row">
          <Printer size={17} /> Thiết bị · {devices.length}
        </span>
      }
      actions={<SellDevicesButton size="sm" tenantId={tenantId} stock={stock} models={models} tenants={[]} />}
    >
      {devices.length === 0 ? (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Shop chưa mua thiết bị nào.
        </p>
      ) : (
        <ul className="invoice-mini">
          {devices.map((d) => (
            <li key={d.id}>
              <span>
                <Link href={`/admin/devices/${d.id}`} className="mono">
                  {d.serial}
                </Link>{' '}
                <span className="muted">
                  {d.brand} {d.model}
                </span>
              </span>
              <span className="muted" style={{ fontSize: 12.5 }}>
                {d.ownership === 'loan' ? 'mượn tạm' : d.warrantyUntil ? `BH đến ${date.format(new Date(d.warrantyUntil))}` : ''}
              </span>
              <Badge tone={DEVICE_STATUS[d.status].tone}>{DEVICE_STATUS[d.status].label}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
