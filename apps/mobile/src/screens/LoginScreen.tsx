import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Stack } from '@pos/ui';
import type { LicenseState } from '@shared/ipc';
import { pos } from '../api';

/**
 * Đăng nhập bằng tài khoản Cổng chủ shop (chủ shop) hoặc tài khoản thu ngân chủ shop tạo.
 * Máy chủ tự kích hoạt điện thoại này — tính vào số máy của gói (giống một máy tính tiền).
 */
export function LoginScreen({ license, onDone }: { license: Exclude<LicenseState, { status: 'active' }>; onDone: (s: LicenseState) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(license.serverUrl);
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Máy chưa từng đăng nhập (địa chỉ mặc định) → lấy địa chỉ backend do web cấu hình
  useEffect(() => {
    if (license.status !== 'none' || !/localhost/.test(license.serverUrl)) return;
    fetch('/app-config')
      .then((r) => (r.ok ? (r.json() as Promise<{ backendUrl?: string }>) : null))
      .then((c) => c?.backendUrl && setServer((cur) => (cur === license.serverUrl ? c.backendUrl! : cur)))
      .catch(() => undefined);
  }, [license]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await pos.license.login(email, password, server));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="m-login">
      <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={64} height={64} />
      <h1>Đăng nhập bán hàng</h1>
      <p className="m-muted">Dùng email chủ shop (Cổng chủ shop) hoặc tài khoản thu ngân chủ shop đã tạo.</p>
      {license.status === 'revoked' && <Alert tone="warning">Máy này đã bị gỡ khỏi cửa hàng{license.tenantName ? ` “${license.tenantName}”` : ''}. Đăng nhập lại để dùng tiếp.</Alert>}
      <form onSubmit={submit}>
        <Stack gap={12}>
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Mật khẩu" htmlFor="password">
            <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {showServer ? (
            <Field label="Địa chỉ máy chủ" htmlFor="server" hint="Chỉ đổi khi được kỹ thuật hướng dẫn">
              <Input id="server" type="url" inputMode="url" value={server} onChange={(e) => setServer(e.target.value)} />
            </Field>
          ) : (
            <button type="button" className="m-link" onClick={() => setShowServer(true)}>
              Đổi địa chỉ máy chủ
            </button>
          )}
          {error && <Alert>{error}</Alert>}
          <Button type="submit" size="lg" block loading={busy}>
            Đăng nhập
          </Button>
        </Stack>
      </form>
    </div>
  );
}
