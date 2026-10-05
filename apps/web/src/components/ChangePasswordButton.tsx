'use client';

import { useState, useTransition } from 'react';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Field, IconButton, Input, Modal, Stack, useFieldErrors, useToast } from '@pos/ui';
import { changeOwnPassword } from '@/app/actions';

/**
 * Đổi mật khẩu của chính mình (Quản trị / Kỹ thuật viên — /admin/auth/password).
 * className có thì hiện nút chữ (thanh bên Admin), không thì nút icon (thanh trên trang kỹ thuật).
 */
export function ChangePasswordButton({ className }: { className?: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'current' | 'next'>();
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const ok = fe.check({
        current: !current && 'Nhập mật khẩu hiện tại',
        next: !next ? 'Nhập mật khẩu mới' : next.length < 10 && 'Mật khẩu mới tối thiểu 10 ký tự',
      });
      if (!ok) return;
      const r = await changeOwnPassword(current, next);
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success('Đã đổi mật khẩu');
      setOpen(false);
      setCurrent('');
      setNext('');
    });

  return (
    <>
      {className ? (
        <Button variant="ghost" size="sm" icon={KeyRound} className={className} onClick={() => setOpen(true)}>
          Đổi mật khẩu
        </Button>
      ) : (
        <IconButton icon={KeyRound} label="Đổi mật khẩu" variant="ghost" size="sm" onClick={() => setOpen(true)} />
      )}
      {open && (
        <Modal
          title="Đổi mật khẩu"
          size="sm"
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <Button type="submit" variant="primary" block loading={pending}>
              Lưu mật khẩu mới
            </Button>
          }
        >
          <Stack gap={12}>
            {error && <Alert>{error}</Alert>}
            <Field label="Mật khẩu hiện tại" required error={fe.errors.current}>
              <Input
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => {
                  setCurrent(e.target.value);
                  fe.clear('current');
                }}
              />
            </Field>
            <Field label="Mật khẩu mới" required error={fe.errors.next} hint="Tối thiểu 10 ký tự">
              <Input
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => {
                  setNext(e.target.value);
                  fe.clear('next');
                }}
              />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
