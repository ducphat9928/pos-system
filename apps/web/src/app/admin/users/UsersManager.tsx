'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, KeyRound, Lock, LockOpen, UserPlus } from 'lucide-react';
import { Alert, Badge, Button, Field, IconButton, Input, Modal, Select, Stack, TableWrap, useFieldErrors, useToast } from '@pos/ui';
import type { AdminAccount, AdminUser } from '@/lib/types';
import { emailError } from '@/lib/validate';
import { createAdminUser, resetAdminPassword, setAdminActive } from '../../actions';

const ROLE: Record<AdminUser['role'], { label: string; tone: 'primary' | 'neutral' }> = {
  super_admin: { label: 'Quản trị', tone: 'primary' },
  technician: { label: 'Kỹ thuật viên', tone: 'neutral' },
};
const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** Danh sách tài khoản + tạo / cấp lại mật khẩu tạm (hiện một lần) / khoá. */
export function UsersManager({ users, meId, loginUrl }: { users: AdminAccount[]; meId: string; loginUrl: string }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<{ email: string; name: string; role: AdminUser['role'] }>({ email: '', name: '', role: 'technician' });
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'email' | 'name' | 'role'>();
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    fe.clear(...(Object.keys(patch) as (keyof typeof form)[]));
  };

  const create = () =>
    start(async () => {
      setError(null);
      if (!fe.check({ name: !form.name.trim() && 'Nhập họ tên', email: emailError(form.email, true) })) return;
      const r = await createAdminUser(form.email.trim(), form.name.trim(), form.role);
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      setCreating(false);
      setForm({ email: '', name: '', role: 'technician' });
      setCopied(false);
      setIssued({ email: r.email, password: r.password });
    });

  const reset = (u: AdminAccount) =>
    start(async () => {
      const r = await resetAdminPassword(u.id);
      if (!r.ok) return void toast.error('Không cấp lại được', r.error);
      setCopied(false);
      setIssued({ email: u.email, password: r.password });
    });

  const toggle = (u: AdminAccount) =>
    start(async () => {
      const r = await setAdminActive(u.id, !u.isActive);
      if (r.ok) toast.success(u.isActive ? 'Đã khoá tài khoản' : 'Đã mở khoá tài khoản');
      else toast.error('Không thực hiện được', r.error);
    });

  const message = issued ? `Đăng nhập: ${loginUrl}\nEmail: ${issued.email}\nMật khẩu tạm: ${issued.password}\n(Đổi mật khẩu sau khi đăng nhập)` : '';

  return (
    <>
      <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 12 }}>
        <Button
          variant="primary"
          icon={UserPlus}
          onClick={() => {
            setError(null);
            fe.setErrors({});
            setCreating(true);
          }}
        >
          Tạo tài khoản
        </Button>
      </div>
      <TableWrap>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Họ tên</th>
              <th>Vai trò</th>
              <th>Đăng nhập gần nhất</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                  {u.id === meId && <span className="muted"> (bạn)</span>}
                  <div className="cell-sub">{u.email}</div>
                </td>
                <td>
                  <Badge tone={ROLE[u.role].tone}>{ROLE[u.role].label}</Badge>
                </td>
                <td className="muted nowrap">{u.lastLoginAt ? dateTime.format(new Date(u.lastLoginAt)) : 'chưa đăng nhập'}</td>
                <td>{u.isActive ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="danger">Đã khoá</Badge>}</td>
                <td>
                  <span className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
                    <IconButton icon={KeyRound} label="Cấp lại mật khẩu tạm" size="sm" variant="ghost" disabled={pending} onClick={() => reset(u)} />
                    {u.id !== meId && (
                      <IconButton
                        icon={u.isActive ? Lock : LockOpen}
                        label={u.isActive ? 'Khoá tài khoản' : 'Mở khoá'}
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => toggle(u)}
                      />
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      {creating && (
        <Modal
          title="Tạo tài khoản"
          size="sm"
          dismissable={false}
          onClose={() => setCreating(false)}
          onSubmit={create}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreating(false)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" icon={UserPlus} loading={pending}>
                Tạo
              </Button>
            </>
          }
        >
          <Stack gap={12}>
            {error && <Alert>{error}</Alert>}
            <Field label="Họ tên" required error={fe.errors.name}>
              <Input autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Email đăng nhập" required error={fe.errors.email}>
              {/* Không dùng type="email": trình duyệt sẽ chặn bằng bong bóng riêng, không hiện lỗi dưới ô */}
              <Input inputMode="email" autoComplete="off" value={form.email} onChange={(e) => set({ email: e.target.value })} />
            </Field>
            <Field label="Vai trò" error={fe.errors.role} hint="Kỹ thuật viên chỉ xem / xử lý thiết bị & bảo hành, chụp ảnh lắp đặt">
              <Select value={form.role} onChange={(e) => set({ role: e.target.value as AdminUser['role'] })}>
                <option value="technician">Kỹ thuật viên</option>
                <option value="super_admin">Quản trị (toàn quyền)</option>
              </Select>
            </Field>
          </Stack>
        </Modal>
      )}

      {issued && (
        <Modal title="Mật khẩu tạm" subtitle="Chỉ hiện một lần — gửi qua Zalo" size="sm" onClose={() => setIssued(null)}>
          <Stack gap={12}>
            <pre className="mono" style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 13.5 }}>
              {message}
            </pre>
            <Button variant="primary" block icon={copied ? Check : Copy} onClick={() => void navigator.clipboard.writeText(message).then(() => setCopied(true))}>
              {copied ? 'Đã sao chép' : 'Sao chép tin nhắn'}
            </Button>
          </Stack>
        </Modal>
      )}
    </>
  );
}
