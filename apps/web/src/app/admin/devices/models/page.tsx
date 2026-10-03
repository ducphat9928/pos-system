import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, TableWrap } from '@pos/ui';
import { backend } from '@/lib/backend';
import type { DeviceModel } from '@/lib/types';
import { AddModelButton, ModelRow } from './ModelControls';

export const metadata: Metadata = { title: 'Mẫu máy' };

export default async function DeviceModelsPage() {
  const models = await backend<DeviceModel[]>('/admin/device-models');
  return (
    <div className="page">
      <Link href="/admin/devices" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        ← Thiết bị
      </Link>
      <PageHeader title="Mẫu máy" subtitle="Giá bán & thời hạn bảo hành mặc định khi bán máy cho shop" actions={<AddModelButton />} />
      <TableWrap>
        {models.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            Chưa có mẫu máy. Thêm máy in K80, máy quét, két tiền… bạn đang bán.
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mẫu máy</th>
                <th>Loại</th>
                <th className="num">Giá nhập</th>
                <th className="num">Giá bán</th>
                <th className="num">Bảo hành</th>
                <th className="num">Trong kho</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <ModelRow key={m.id} model={m} />
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
    </div>
  );
}
