'use client';

import { useActionState } from 'react';
import { LogIn, Lock, Mail } from 'lucide-react';
import { Alert, Button, Field, Input, Stack } from '@pos/ui';
import { login } from '../actions';

export function LoginForm({ expired }: { expired: boolean }) {
  const [state, action, pending] = useActionState(login, null);
  const error = state && !state.ok ? state : null;
  return (
    <form noValidate action={action}>
      <Stack gap={16}>
        {expired && !state && <Alert tone="warning">Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.</Alert>}
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <Field label="Email" required error={error?.fields?.['email']}>
          <Input name="email" type="email" icon={Mail} autoComplete="username" autoFocus required defaultValue={error?.values?.['email'] ?? 'admin@pos.local'} />
        </Field>
        <Field label="Mật khẩu" required error={error?.fields?.['password']}>
          <Input name="password" type="password" icon={Lock} autoComplete="current-password" required />
        </Field>
        <Button type="submit" variant="primary" size="lg" block icon={LogIn} loading={pending}>
          Đăng nhập
        </Button>
      </Stack>
    </form>
  );
}
