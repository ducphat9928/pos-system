'use client';

import { useActionState, useEffect, useTransition } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Field, IconButton, Input, Stack, useToast } from '@pos/ui';
import { createHoliday, deleteHoliday } from '../../actions';

export function HolidayForm() {
  const toast = useToast();
  const [state, action, pending] = useActionState(createHoliday, null);
  useEffect(() => {
    if (state?.ok) toast.success(state.message ?? 'Đã thêm');
  }, [state, toast]);
  const error = state && !state.ok ? state : null;
  const v = error?.values ?? {};
  return (
    <form noValidate action={action}>
      <Stack gap={14}>
        {error && <Alert>{error.error}</Alert>}
        <Field label="Tên" required error={error?.fields?.['name']}>
          <Input name="name" placeholder="VD: Tết Nguyên đán 2027" defaultValue={v['name']} required />
        </Field>
        <Field label="Từ ngày" required error={error?.fields?.['startsOn']}>
          <Input name="startsOn" type="date" defaultValue={v['startsOn']} required />
        </Field>
        <Field label="Đến ngày (tính cả ngày này)" required error={error?.fields?.['endsOn']}>
          <Input name="endsOn" type="date" defaultValue={v['endsOn']} required />
        </Field>
        <Button type="submit" variant="primary" icon={Plus} loading={pending}>
          Thêm kỳ nghỉ
        </Button>
      </Stack>
    </form>
  );
}

export function HolidayRow({ id, name, range }: { id: string; name: string; range: string }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <tr>
      <td style={{ fontWeight: 500 }}>{name}</td>
      <td className="mono">{range}</td>
      <td className="cell-actions">
        <IconButton
          size="sm"
          variant="danger-ghost"
          icon={Trash2}
          label="Xoá kỳ nghỉ"
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await deleteHoliday(id);
              if (r.ok) toast.success(r.message ?? 'Đã xoá');
              else toast.error('Không xoá được', r.error);
            })
          }
        />
      </td>
    </tr>
  );
}
