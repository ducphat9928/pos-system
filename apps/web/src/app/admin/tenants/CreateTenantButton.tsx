'use client';

import { useActionState, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { Alert, Button, Modal, Stack } from '@pos/ui';
import type { DeviceModel, Plan } from '@/lib/types';
import { createTenant } from '../../actions';
import { TenantFormFields, TenantSetupFields } from './TenantFormFields';

type SetupData = { plans: Plan[]; models: DeviceModel[] };

export function CreateTenantButton({ plans, models }: SetupData) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>
        Thêm cửa hàng
      </Button>
      {open && <CreateTenantModal plans={plans} models={models} onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateTenantModal({ plans, models, onClose }: SetupData & { onClose: () => void }) {
  // Thành công → server action redirect sang trang chi tiết, modal tự biến mất.
  const [state, action, pending] = useActionState(createTenant, null);
  const error = state && !state.ok ? state : null;
  return (
    <Modal title="Thêm cửa hàng" subtitle="Chọn loại cửa hàng + quy mô → tự gợi ý gói và thiết bị, sửa lại được" size="lg" dismissable={false} onClose={onClose}>
      <form noValidate action={action}>
        <Stack gap={18}>
          {error && <Alert>{error.error}</Alert>}
          <TenantSetupFields plans={plans} models={models} />
          <TenantFormFields fields={error?.fields} values={error?.values} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={onClose}>
              Huỷ
            </Button>
            <Button type="submit" variant="primary" icon={Save} loading={pending}>
              Tạo cửa hàng
            </Button>
          </div>
        </Stack>
      </form>
    </Modal>
  );
}
