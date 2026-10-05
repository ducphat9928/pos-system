'use client';

import { useActionState } from 'react';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Field, Input, Stack } from '@pos/ui';
import { changeOwnerPassword } from '../../actions';

export function PasswordForm() {
  const [state, action, pending] = useActionState(changeOwnerPassword, null);
  const fields = state && !state.ok ? state.fields : undefined;
  return (
    <form noValidate action={action}>
      <Stack gap={14}>
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="success">{state.message}</Alert>}
        <Field label="Mật khẩu hiện tại" required error={fields?.['current']}>
          <Input name="current" type="password" autoComplete="current-password" required autoFocus />
        </Field>
        <Field label="Mật khẩu mới" required error={fields?.['next']} hint="Tối thiểu 8 ký tự">
          <Input name="next" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Field label="Nhập lại mật khẩu mới" required error={fields?.['confirm']}>
          <Input name="confirm" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Button type="submit" variant="primary" icon={KeyRound} loading={pending}>
          Đổi mật khẩu
        </Button>
      </Stack>
    </form>
  );
}
