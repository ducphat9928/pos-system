import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { backend } from '@/lib/backend';
import { getPageSize } from '@/lib/paging';
import type { DeviceModel } from '@/lib/types';
import { CatalogView } from './CatalogView';
import { AddModelButton } from './ModelControls';
import { BackLink } from '../../BackLink';

export const metadata: Metadata = { title: 'Danh mục thiết bị & vật tư' };

export default async function DeviceModelsPage() {
  const [models, pageSize] = await Promise.all([backend<DeviceModel[]>('/admin/device-models'), getPageSize()]);
  return (
    <div className="page">
      <BackLink href="/admin/devices">Thiết bị</BackLink>
      <PageHeader
        title="Danh mục thiết bị & vật tư"
        subtitle="Ảnh, giá nhập / giá bán, tồn kho — máy bán theo serial, giấy in / tem / phụ kiện bán theo số lượng"
        actions={<AddModelButton />}
      />
      <CatalogView models={models} pageSize={pageSize} />
    </div>
  );
}
