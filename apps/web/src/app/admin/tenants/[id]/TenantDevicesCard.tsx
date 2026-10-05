'use client';

import Link from 'next/link';
import { Printer } from 'lucide-react';
import { Badge, Card } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_STATUS, type Device, type DeviceModel, type SupplyMove } from '@/lib/types';
import { SellDevicesButton } from '../../devices/DeviceControls';
import { ModelThumb } from '../../devices/models/ModelControls';
import { SellSuppliesButton } from '../../devices/SupplyControls';
import { SerialText } from '@/components/SerialText';

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

interface Props {
  tenantId: string;
  devices: Device[];
  stock: Device[];
  models: DeviceModel[];
  /** Vật tư shop đã mua (supply_moves kind = sale), mới nhất trước. */
  supplies: SupplyMove[];
}

/** Thiết bị shop đã mua / đang mượn + vật tư đã mua + nút bán máy / bán vật tư cho shop này. */
export function TenantDevicesCard({ tenantId, devices, stock, models, supplies }: Props) {
  const byModel = new Map(models.map((m) => [m.id, m]));
  const sold = supplies.filter((s) => s.kind === 'sale');
  return (
    <Card
      title={
        <span className="row">
          <Printer size={17} /> Thiết bị & vật tư · {devices.length}
        </span>
      }
      actions={
        <div className="row" style={{ gap: 6 }}>
          <SellSuppliesButton size="sm" tenantId={tenantId} models={models} />
          <SellDevicesButton size="sm" tenantId={tenantId} stock={stock} models={models} tenants={[]} />
        </div>
      }
    >
      {devices.length === 0 && sold.length === 0 ? (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Shop chưa mua thiết bị / vật tư nào.
        </p>
      ) : (
        <ul className="invoice-mini">
          {devices.map((d) => {
            const m = byModel.get(d.modelId);
            return (
              <li key={d.id}>
                <span className="row" style={{ gap: 8 }}>
                  {m && <ModelThumb model={m} size={30} />}
                  <span>
                    <Link href={`/admin/devices/${d.id}`} className="mono">
                      <SerialText serial={d.serial} />
                    </Link>{' '}
                    <span className="muted">
                      {d.brand} {d.model}
                    </span>
                  </span>
                </span>
                <span className="muted" style={{ fontSize: 12.5 }}>
                  {d.ownership === 'loan' ? 'mượn tạm' : d.warrantyUntil ? `BH đến ${date.format(new Date(d.warrantyUntil))}` : ''}
                </span>
                <Badge tone={DEVICE_STATUS[d.status].tone}>{DEVICE_STATUS[d.status].label}</Badge>
              </li>
            );
          })}
          {sold.map((s) => (
            <li key={s.id}>
              <span className="row" style={{ gap: 8 }}>
                <ModelThumb model={{ image: s.image, type: byModel.get(s.modelId)?.type ?? 'paper', brand: s.brand, model: s.model }} size={30} />
                <span>
                  <b>
                    {-s.qty} {s.unit}
                  </b>{' '}
                  <span className="muted">
                    {s.brand} {s.model}
                  </span>
                </span>
              </span>
              <span className="muted" style={{ fontSize: 12.5 }}>
                {date.format(new Date(s.createdAt))} · {formatVnd(-s.qty * s.unitPrice)}đ
              </span>
              {s.invoiceCode ? (
                <Link href={`/admin/invoices/${s.invoiceId}`} className="mono" style={{ fontSize: 12.5 }}>
                  {s.invoiceCode}
                </Link>
              ) : (
                <Badge tone="neutral">Không hoá đơn</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
