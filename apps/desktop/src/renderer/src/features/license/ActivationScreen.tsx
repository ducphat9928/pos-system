import { useState } from 'react';
import { KeyRound, Lock, LogIn, Mail, Server, ShieldX } from 'lucide-react';
import { BRAND } from '@pos/shared-types';
import { Alert, BrandMark, Button, Field, Input, Segmented, Stack, useFieldErrors } from '@pos/ui';
import { useLicense } from '../../hooks/useLicense';
import { SupportLine, useSupportInfo } from '../settings/SupportCard';
import './license.css';

type Mode = 'login' | 'code';

const SERVER_RE = /^https?:\/\/[^\s]+$/;

/**
 * Màn chặn khi máy chưa kích hoạt hoặc đã bị thu hồi. Hai cách vào:
 * đăng nhập tài khoản chủ shop / thu ngân (máy tự kích hoạt), hoặc mã kích hoạt nhà cung cấp gửi.
 */
export function ActivationScreen() {
  const support = useSupportInfo();
  const { license, activate, login } = useLicense();
  const [mode, setMode] = useState<Mode>('login');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(license?.serverUrl ?? '');
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fe = useFieldErrors<'code' | 'email' | 'password' | 'server'>();
  const revoked = license?.status === 'revoked';

  // Chưa kích hoạt thì không vào được Cài đặt → cho xuất log ngay tại đây để gửi hỗ trợ.
  const exportLogs = async () => {
    try {
      const res = await window.pos.ops.exportLogs();
      if (res.path) await window.pos.data.showInFolder(res.path);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    fe.setErrors({});
  };

  const submit = async () => {
    setError(null);
    const badServer = !!server.trim() && !SERVER_RE.test(server.trim());
    const ok = fe.check({
      ...(mode === 'code'
        ? { code: !code.trim() ? 'Nhập mã kích hoạt' : code.trim().length < 5 && 'Mã kích hoạt chưa đủ (dạng TÊNSHOP-XXXXXX)' }
        : {
            email: !email.trim() ? 'Nhập email' : !/^\S+@\S+\.\S+$/.test(email.trim()) && 'Email không hợp lệ',
            password: !password && 'Nhập mật khẩu',
          }),
      server: badServer && 'Địa chỉ máy chủ không hợp lệ (vd: https://pos.tenmien.vn)',
    });
    if (!ok) {
      // Ô máy chủ đang ẩn mà sai → mở ra cho thấy lỗi
      if (badServer) setShowServer(true);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'code') await activate(code, server);
      else await login(email, password, server);
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Địa chỉ máy chủ/.test(msg)) {
        setShowServer(true);
        fe.setErrors({ server: msg });
      } else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="activation">
      <form
        noValidate
        className="activation__card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="activation__head">
          {revoked ? (
            <div className="activation__logo">
              <ShieldX size={28} />
            </div>
          ) : (
            <BrandMark size={56} />
          )}
          <h1>{revoked ? 'Máy đã bị thu hồi' : `Đăng nhập ${BRAND.name}`}</h1>
          <p className="muted">
            {revoked
              ? `Máy này không còn quyền sử dụng${license.tenantName ? ` cho ${license.tenantName}` : ''}. Đăng nhập hoặc nhập mã kích hoạt mới để dùng lại.`
              : mode === 'login'
                ? 'Đăng nhập bằng tài khoản chủ cửa hàng hoặc thu ngân.'
                : 'Nhập mã kích hoạt nhà cung cấp gửi cho cửa hàng (dạng TÊNSHOP-XXXXXX).'}
          </p>
        </div>

        <Stack gap={16}>
          <Segmented<Mode>
            value={mode}
            onChange={switchMode}
            items={[
              { id: 'login', label: 'Tài khoản' },
              { id: 'code', label: 'Mã kích hoạt' },
            ]}
          />
          {error && <Alert>{error}</Alert>}
          {mode === 'login' ? (
            <>
              <Field label="Email" required error={fe.errors.email}>
                <Input
                  key="email"
                  autoFocus
                  size="lg"
                  icon={Mail}
                  type="email"
                  autoComplete="username"
                  placeholder="ten@cuahang.vn"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    fe.clear('email');
                  }}
                />
              </Field>
              <Field label="Mật khẩu" required error={fe.errors.password}>
                <Input
                  size="lg"
                  icon={Lock}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    fe.clear('password');
                  }}
                />
              </Field>
            </>
          ) : (
            <Field label="Mã kích hoạt" required error={fe.errors.code}>
              <Input
                key="code"
                autoFocus
                size="lg"
                icon={KeyRound}
                className="mono activation__code"
                placeholder="MINHPHAT-7K2Q9X"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  fe.clear('code');
                }}
              />
            </Field>
          )}

          {showServer ? (
            <Field label="Địa chỉ máy chủ" error={fe.errors.server} hint="Chỉ đổi khi nhà cung cấp hướng dẫn">
              <Input
                icon={Server}
                className="mono"
                value={server}
                onChange={(e) => {
                  setServer(e.target.value);
                  fe.clear('server');
                }}
              />
            </Field>
          ) : (
            <button type="button" className="activation__link" onClick={() => setShowServer(true)}>
              Máy chủ: {server || 'mặc định'} · đổi
            </button>
          )}

          <Button type="submit" variant="primary" size="lg" block icon={mode === 'login' ? LogIn : KeyRound} loading={busy}>
            {mode === 'login' ? 'Đăng nhập' : 'Kích hoạt'}
          </Button>

          {license && (
            <p className="activation__device">
              Mã máy: <span className="mono">{license.deviceId.slice(0, 8)}</span> · cần Internet lần đầu, sau đó dùng được offline
            </p>
          )}
          {error && (
            <button type="button" className="activation__link" onClick={() => void exportLogs()}>
              Không vào được? Xuất log gửi hỗ trợ
            </button>
          )}
          {error && <SupportLine support={support} />}
        </Stack>
      </form>
    </div>
  );
}
