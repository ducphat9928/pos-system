'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, KeyRound, Lock, LockOpen, UserPlus } from 'lucide-react';
import { phoneError } from '@pos/shared-types';
import { Alert, Badge, Button, Card, Field, IconButton, Input, Modal, PhoneInput, Stack, useFieldErrors, useToast } from '@pos/ui';
import { emailError } from '@/lib/validate';
import { createStaff, resetStaffPassword, setStaffActive } from '../../actions';

export interface StaffAccount {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: 'owner' | 'cashier';
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

/** Chủ shop tạo / cấp lại mật khẩu / khoá tài khoản thu ngân. Mật khẩu tạm hiện một lần để gửi qua Zalo. */
export function StaffManager({ staff, maxStaff, appUrl }: { staff: StaffAccount[]; maxStaff: number; appUrl: string }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'email' | 'name' | 'phone'>();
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
      const ok = fe.check({
        name: !form.name.trim() && 'Nhập họ tên',
        email: emailError(form.email, true),
        phone: phoneError(form.phone),
      });
      if (!ok) return;
      const r = await createStaff(form.email.trim(), form.name.trim(), form.phone.trim());
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      setCreating(false);
      setForm({ email: '', name: '', phone: '' });
      setCopied(false);
      setIssued({ email: r.email, password: r.password });
    });

  const reset = (u: StaffAccount) =>
    start(async () => {
      const r = await resetStaffPassword(u.id);
      if (!r.ok) return void toast.error('Không cấp lại được', r.error);
      setCopied(false);
      setIssued({ email: u.email, password: r.password });
    });

  const toggle = (u: StaffAccount) =>
    start(async () => {
      const r = await setStaffActive(u.id, !u.isActive);
      if (r.ok) toast.success(u.isActive ? 'Đã khoá tài khoản' : 'Đã mở khoá tài khoản');
      else toast.error('Không thực hiện được', r.error);
    });

  // Gói giới hạn số thu ngân đang mở (maxStaff = 0 → chỉ tài khoản chủ shop)
  const activeCashiers = staff.filter((u) => u.role === 'cashier' && u.isActive).length;
  const full = activeCashiers >= maxStaff;
  // Gói 1 tài khoản: chủ shop kiêm luôn thu ngân — không có mục tạo thu ngân
  const solo = maxStaff <= 0 && !staff.some((u) => u.role === 'cashier');

  const message = issued ? `App bán hàng: ${appUrl}\n(Mở bằng Chrome → menu ⋮ → "Cài đặt ứng dụng")\nEmail: ${issued.email}\nMật khẩu tạm: ${issued.password}` : '';

  return (
    <Card
      title="Tài khoản"
      description={
        solo
          ? 'Gói hiện tại dùng 1 tài khoản toàn quyền: bán hàng, thu ngân, kho, thu chi, báo cáo'
          : 'Chủ shop và thu ngân đều đăng nhập được app bán hàng; mỗi máy đăng nhập tính vào số máy POS của gói'
      }
      actions={
        !solo && (
          <Button
            size="sm"
            variant="primary"
            icon={UserPlus}
            disabled={full}
            onClick={() => {
              setError(null);
              fe.setErrors({});
              setCreating(true);
            }}
          >
            Thêm thu ngân
          </Button>
        )
      }
    >
      {full && (
        <Alert tone="info" className="mb">
          {maxStaff > 0
            ? `Đã đủ ${maxStaff} tài khoản thu ngân của gói hiện tại — khoá bớt tài khoản cũ hoặc nâng gói để thêm.`
            : 'Một người nắm mọi quyền: đăng nhập app bán hàng để bán, thu tiền, nhập kho, lập phiếu thu chi (không cần duyệt). Cần tài khoản riêng cho nhân viên thu ngân thì nâng lên gói Nâng cao.'}
        </Alert>
      )}
      <ul className="invoice-mini">
        {staff.map((u) => (
          <li key={u.id}>
            <span>
              <b>{u.name}</b> <span className="muted">{u.email}</span>
              <div className="muted" style={{ fontSize: 12 }}>
                {u.role === 'owner' ? (solo ? 'Chủ shop · toàn quyền' : 'Chủ shop') : 'Thu ngân'} · {u.lastLoginAt ? `đăng nhập ${dateTime.format(new Date(u.lastLoginAt))}` : 'chưa đăng nhập'}
              </div>
            </span>
            <span>
              {!u.isActive ? <Badge tone="danger">Đã khoá</Badge> : u.mustChangePassword ? <Badge tone="warning">Mật khẩu tạm</Badge> : <Badge tone="success">Đang dùng</Badge>}
            </span>
            <span className="row" style={{ gap: 2 }}>
              {u.role === 'cashier' && (
                <>
                  <IconButton icon={KeyRound} label="Cấp lại mật khẩu tạm" size="sm" variant="ghost" disabled={pending} onClick={() => reset(u)} />
                  <IconButton icon={u.isActive ? Lock : LockOpen} label={u.isActive ? 'Khoá tài khoản' : 'Mở khoá'} size="sm" variant="ghost" disabled={pending} onClick={() => toggle(u)} />
                </>
              )}
            </span>
          </li>
        ))}
      </ul>

      {creating && (
        <Modal
          title="Thêm thu ngân"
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
            <Field label="Số điện thoại" error={fe.errors.phone}>
              <PhoneInput value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Field>
          </Stack>
        </Modal>
      )}

      {issued && (
        <Modal title="Mật khẩu tạm" subtitle="Chỉ hiện một lần — gửi cho nhân viên qua Zalo" size="sm" onClose={() => setIssued(null)}>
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
    </Card>
  );
}
