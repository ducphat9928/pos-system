'use client';

import { useActionState, useEffect, useTransition } from 'react';
import { Plus, Power, PowerOff, RefreshCw, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Field, IconButton, Input, Stack, useToast } from '@pos/ui';
import type { ActionResult } from '@/lib/backend';
import { createHoliday, deleteHoliday, setHolidayDisabled, syncVnHolidays } from '../../actions';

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

/** Thêm ngay lễ Việt Nam năm nay / năm sau — job backend mỗi giờ cũng tự làm. */
export function SyncVnButton() {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      icon={RefreshCw}
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await syncVnHolidays();
          if (r.ok) toast.success(r.message ?? 'Đã cập nhật');
          else toast.error('Không cập nhật được', r.error);
        })
      }
    >
      Cập nhật lễ Việt Nam
    </Button>
  );
}

export function HolidayRow({ id, name, range, auto, disabled }: { id: string; name: string; range: string; auto: boolean; disabled: boolean }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, failTitle: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? 'Đã lưu');
      else toast.error(failTitle, r.error);
    });
  return (
    <tr style={disabled ? { opacity: 0.55 } : undefined}>
      <td style={{ fontWeight: 500 }}>
        {name}{' '}
        {auto && <Badge tone={disabled ? 'neutral' : 'primary'}>{disabled ? 'Tự động · đã tắt' : 'Tự động'}</Badge>}
      </td>
      <td className="mono">{range}</td>
      <td className="cell-actions">
        {auto ? (
          <IconButton
            size="sm"
            icon={disabled ? Power : PowerOff}
            label={disabled ? 'Bật lại kỳ nghỉ' : 'Tắt kỳ nghỉ'}
            loading={pending}
            onClick={() => run(() => setHolidayDisabled(id, !disabled), 'Không lưu được')}
          />
        ) : (
          <IconButton
            size="sm"
            variant="danger-ghost"
            icon={Trash2}
            label="Xoá kỳ nghỉ"
            loading={pending}
            onClick={() => run(() => deleteHoliday(id), 'Không xoá được')}
          />
        )}
      </td>
    </tr>
  );
}
