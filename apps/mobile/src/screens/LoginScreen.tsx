import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mail, Server } from 'lucide-react';
import { Alert, Button, Field, Input, Stack, useFieldErrors } from '@pos/ui';
import type { LicenseState } from '@shared/ipc';
import { pos } from '../api';
import { IosInstallHint } from '../components/IosInstallHint';
import { rememberServer, returnUrl, zaloEnabled } from '../zalo';

/**
 * Đăng nhập bằng tài khoản Cổng chủ shop (chủ shop) hoặc tài khoản thu ngân chủ shop tạo, hoặc bằng Zalo đã liên kết.
 * Máy chủ tự kích hoạt điện thoại này — tính vào số máy của gói (giống một máy tính tiền).
 */
export function LoginScreen({
  license,
  onDone,
  initialError = null,
}: {
  license: Exclude<LicenseState, { status: 'active' }>;
  onDone: (s: LicenseState) => void;
  initialError?: string | null;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [server, setServer] = useState(license.serverUrl);
  const [showServer, setShowServer] = useState(false);
  const [logoTaps, setLogoTaps] = useState(0);
  const [busy, setBusy] = useState<'password' | 'zalo' | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [zalo, setZalo] = useState(false);
  const fe = useFieldErrors<'email' | 'password' | 'server'>();
  const serverError = () => (server.trim() && !/^https?:\/\/\S+$/.test(server.trim()) ? 'Địa chỉ máy chủ không hợp lệ (vd: https://pos.tenmien.vn)' : null);

  // Máy chưa từng đăng nhập (địa chỉ mặc định) → lấy địa chỉ backend do web cấu hình
  useEffect(() => {
    if (license.status !== 'none' || !/localhost/.test(license.serverUrl)) return;
    fetch('/app-config')
      .then((r) => (r.ok ? (r.json() as Promise<{ backendUrl?: string }>) : null))
      .then((c) => c?.backendUrl && setServer((cur) => (cur === license.serverUrl ? c.backendUrl! : cur)))
      .catch(() => undefined);
  }, [license]);

  // Nút Zalo chỉ hiện khi Admin đã bật đăng nhập Zalo cho app bán hàng
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => void zaloEnabled(server).then((on) => !cancelled && setZalo(on)), 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [server]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const ok = fe.check({
      email: !email.trim() ? 'Nhập email' : !/^\S+@\S+\.\S+$/.test(email.trim()) && 'Email không hợp lệ',
      password: !password && 'Nhập mật khẩu',
      server: serverError(),
    });
    if (!ok) {
      if (serverError()) setShowServer(true);
      return;
    }
    setBusy('password');
    try {
      onDone(await pos.license.login(email, password, server));
    } catch (err) {
      const msg = (err as Error).message;
      if (/^Địa chỉ máy chủ/.test(msg)) {
        setShowServer(true);
        fe.setErrors({ server: msg });
      } else setError(msg);
    } finally {
      setBusy(null);
    }
  }

  async function withZalo() {
    setError(null);
    if (!fe.check({ server: serverError() })) return setShowServer(true);
    setBusy('zalo');
    try {
      rememberServer(server);
      location.href = await pos.license.zaloLoginUrl(returnUrl(), server);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="m-login">
      <div className="m-login__brand">
        {/* Chủ shop / thu ngân không thấy ô máy chủ; kỹ thuật chạm logo 5 lần để mở */}
        <img
          className="m-login__logo"
          src={`${import.meta.env.BASE_URL}icon.svg`}
          alt=""
          width={72}
          height={72}
          onClick={() => {
            if (logoTaps + 1 >= 5) setShowServer(true);
            setLogoTaps(logoTaps + 1);
          }}
        />
        <h1>Đăng nhập bán hàng</h1>
        <p className="m-muted">Dùng email chủ shop (Cổng chủ shop) hoặc tài khoản thu ngân chủ shop đã tạo.</p>
      </div>
      <div className="m-login__card">
        <IosInstallHint />
        {license.status === 'revoked' && <Alert tone="warning">Máy này đã bị gỡ khỏi cửa hàng{license.tenantName ? ` “${license.tenantName}”` : ''}. Đăng nhập lại để dùng tiếp.</Alert>}
        <form onSubmit={submit} noValidate>
          <Stack gap={12}>
            <Field label="Email" htmlFor="email" required error={fe.errors.email}>
              <Input
                id="email"
                icon={Mail}
                placeholder="ten@cuahang.vn"
                type="email"
                inputMode="email"
                autoComplete="username"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  fe.clear('email');
                }}
              />
            </Field>
            <Field label="Mật khẩu" htmlFor="password" required error={fe.errors.password}>
              <Input
                id="password"
                icon={Lock}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                right={
                  <button
                    type="button"
                    className="m-icon-btn m-login__eye"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                }
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  fe.clear('password');
                }}
              />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button type="submit" variant="primary" size="lg" block loading={busy === 'password'} disabled={!!busy}>
              Đăng nhập
            </Button>
            {showServer && (
              <Field label="Địa chỉ máy chủ" htmlFor="server" error={fe.errors.server} hint="Chỉ đổi khi được kỹ thuật hướng dẫn">
                <Input
                  id="server"
                  icon={Server}
                  type="url"
                  inputMode="url"
                  value={server}
                  onChange={(e) => {
                    setServer(e.target.value);
                    fe.clear('server');
                  }}
                />
              </Field>
            )}
          </Stack>
        </form>
        {zalo && (
          <div className="m-login__alt">
            <div className="m-or">hoặc</div>
            <Button variant="secondary" size="lg" block loading={busy === 'zalo'} disabled={!!busy} onClick={() => void withZalo()}>
              <span className="m-zalo-mark" aria-hidden>
                Z
              </span>
              Đăng nhập bằng Zalo
            </Button>
            <p className="m-muted m-small">Zalo cần được liên kết trước: đăng nhập bằng email một lần, vào Thêm → Liên kết Zalo.</p>
          </div>
        )}
      </div>
    </div>
  );
}
