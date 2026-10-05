'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, KeyRound, Lock, LockOpen, UserPlus, UserRound } from 'lucide-react';
import { Alert, Badge, Button, Card, Field, IconButton, Input, Modal, PhoneInput, Stack, useToast } from '@pos/ui';
import type { OwnerAccount } from '@/lib/types';
import { createOwnerAccount, resetOwnerPassword, setOwnerActive } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** Tài khoản đăng nhập cổng chủ shop (/portal) — mật khẩu tạm hiện một lần, chủ shop phải đổi lần đầu. */
export function OwnerAccountsCard({ tenantId, owners, portalUrl }: { tenantId: string; owners: OwnerAccount[]; portalUrl: string }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const create = () =>
    start(async () => {
      setError(null);
      const r = await createOwnerAccount(tenantId, form.email, form.name, form.phone);
      if (!r.ok) return setError(r.error);
      setCreating(false);
      setForm({ email: '', name: '', phone: '' });
      setCopied(false);
      setIssued({ email: r.email, password: r.password });
    });

  const reset = (o: OwnerAccount) =>
    start(async () => {
      const r = await resetOwnerPassword(tenantId, o.id);
      if (!r.ok) return void toast.error('Không cấp lại được', r.error);
      setCopied(false);
      setIssued({ email: o.email, password: r.password });
    });

  const toggle = (o: OwnerAccount) =>
    start(async () => {
      const r = await setOwnerActive(tenantId, o.id, !o.isActive);
      if (r.ok) toast.success(o.isActive ? 'Đã khoá tài khoản' : 'Đã mở khoá tài khoản');
      else toast.error('Không thực hiện được', r.error);
    });

  const message = issued ? `Cổng chủ cửa hàng: ${portalUrl}\nEmail: ${issued.email}\nMật khẩu tạm: ${issued.password}\n(Đổi mật khẩu ở lần đăng nhập đầu)` : '';

  return (
    <Card
      title={
        <span className="row">
          <UserRound size={17} /> Tài khoản chủ shop
        </span>
      }
      description="Đăng nhập cổng chủ shop xem doanh thu, hoá đơn, thiết bị"
      actions={
        <Button size="sm" icon={UserPlus} onClick={() => setCreating(true)}>
          Tạo tài khoản
        </Button>
      }
    >
      {owners.length === 0 ? (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Chưa có tài khoản.
        </p>
      ) : (
        <ul className="invoice-mini">
          {owners.map((o) => (
            <li key={o.id}>
              <span>
                <b>{o.name}</b> <span className="muted">{o.email}</span>
                <div className="muted" style={{ fontSize: 12 }}>
                  {o.lastLoginAt ? `đăng nhập ${dateTime.format(new Date(o.lastLoginAt))}` : 'chưa đăng nhập'}
                </div>
              </span>
              <span>
                {!o.isActive ? <Badge tone="danger">Đã khoá</Badge> : o.mustChangePassword ? <Badge tone="warning">Mật khẩu tạm</Badge> : <Badge tone="success">Đang dùng</Badge>}
              </span>
              <span className="row" style={{ gap: 2 }}>
                <IconButton icon={KeyRound} label="Cấp lại mật khẩu tạm" size="sm" variant="ghost" disabled={pending} onClick={() => reset(o)} />
                <IconButton
                  icon={o.isActive ? Lock : LockOpen}
                  label={o.isActive ? 'Khoá tài khoản' : 'Mở khoá'}
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => toggle(o)}
                />
              </span>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <Modal
          title="Tạo tài khoản chủ shop"
          size="sm"
          dismissable={false}
          onClose={() => setCreating(false)}
          onSubmit={create}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreating(false)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" icon={UserPlus} loading={pending} disabled={!form.email || !form.name}>
                Tạo
              </Button>
            </>
          }
        >
          <Stack gap={12}>
            {error && <Alert>{error}</Alert>}
            <Field label="Họ tên" required>
              <Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Email đăng nhập" required>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Số điện thoại">
              <PhoneInput value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
          </Stack>
        </Modal>
      )}

      {issued && (
        <Modal title="Mật khẩu tạm" subtitle="Chỉ hiện một lần — gửi cho chủ shop qua Zalo" size="sm" onClose={() => setIssued(null)}>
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
