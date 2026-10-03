'use client';

import { useActionState, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { Alert, Button, Modal, Stack } from '@pos/ui';
import { createTenant } from '../../actions';
import { TenantFormFields } from './TenantFormFields';

export function CreateTenantButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>
        Thêm cửa hàng
      </Button>
      {open && <CreateTenantModal onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateTenantModal({ onClose }: { onClose: () => void }) {
  // Thành công → server action redirect sang trang chi tiết, modal tự biến mất.
  const [state, action, pending] = useActionState(createTenant, null);
  const error = state && !state.ok ? state : null;
  return (
    <Modal title="Thêm cửa hàng" subtitle="Tạo xong có thể đăng ký gói cước và cấp mã kích hoạt" size="lg" dismissable={false} onClose={onClose}>
      <form action={action}>
        <Stack gap={18}>
          {error && <Alert>{error.error}</Alert>}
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
