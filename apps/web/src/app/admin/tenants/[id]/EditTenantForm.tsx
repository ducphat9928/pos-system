'use client';

import { useActionState, useEffect } from 'react';
import { Save } from 'lucide-react';
import { Alert, Button, Stack, useToast } from '@pos/ui';
import type { Tenant } from '@/lib/types';
import { updateTenant } from '../../../actions';
import { TenantFormFields } from '../TenantFormFields';

export function EditTenantForm({ tenant, justCreated }: { tenant: Tenant; justCreated: boolean }) {
  const toast = useToast();
  const [state, action, pending] = useActionState(updateTenant.bind(null, tenant.id), null);

  useEffect(() => {
    if (state?.ok) toast.success(state.message ?? 'Đã lưu');
  }, [state, toast]);

  useEffect(() => {
    if (justCreated) toast.success('Đã tạo cửa hàng', tenant.name);
    // chỉ báo một lần khi vừa tạo
  }, []);

  const error = state && !state.ok ? state : null;
  return (
    // key theo updatedAt: lưu xong, form nhận lại giá trị mới từ server
    <form action={action} key={tenant.updatedAt}>
      <Stack gap={18}>
        {error && <Alert>{error.error}</Alert>}
        <TenantFormFields tenant={tenant} fields={error?.fields} values={error?.values} showStatus />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="submit" variant="primary" icon={Save} loading={pending}>
            Lưu thay đổi
          </Button>
        </div>
      </Stack>
    </form>
  );
}
