import { useState } from 'react';
import { KeyRound, Server, ShieldX } from 'lucide-react';
import { BRAND } from '@pos/shared-types';
import { Alert, BrandMark, Button, Field, Input, Stack, useFieldErrors } from '@pos/ui';
import { useLicense } from '../../hooks/useLicense';
import { SupportLine, useSupportInfo } from '../settings/SupportCard';
import './license.css';

/** Màn chặn khi máy chưa kích hoạt hoặc đã bị thu hồi. */
export function ActivationScreen() {
  const support = useSupportInfo();
  const { license, activate } = useLicense();
  const [code, setCode] = useState('');
  const [server, setServer] = useState(license?.serverUrl ?? '');
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fe = useFieldErrors<'code' | 'server'>();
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

  const submit = async () => {
    setError(null);
    const ok = fe.check({
      code: !code.trim() ? 'Nhập mã kích hoạt' : code.trim().length < 5 && 'Mã kích hoạt chưa đủ (dạng TÊNSHOP-XXXXXX)',
      server: !!server.trim() && !/^https?:\/\/[^\s]+$/.test(server.trim()) && 'Địa chỉ máy chủ không hợp lệ (vd: https://pos.tenmien.vn)',
    });
    if (!ok) {
      // Ô máy chủ đang ẩn mà sai → mở ra cho thấy lỗi
      if (server.trim() && !/^https?:\/\/[^\s]+$/.test(server.trim())) setShowServer(true);
      return;
    }
    setBusy(true);
    try {
      await activate(code, server);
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
      <form noValidate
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
          <h1>{revoked ? 'Máy đã bị thu hồi' : `Kích hoạt ${BRAND.name}`}</h1>
          <p className="muted">
            {revoked
              ? `Máy này không còn quyền sử dụng${license.tenantName ? ` cho ${license.tenantName}` : ''}. Nhập mã kích hoạt mới để dùng lại.`
              : 'Nhập mã kích hoạt nhà cung cấp gửi cho cửa hàng (dạng TÊNSHOP-XXXXXX).'}
          </p>
        </div>

        <Stack gap={16}>
          {error && <Alert>{error}</Alert>}
          <Field label="Mã kích hoạt" required error={fe.errors.code}>
            <Input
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

          <Button type="submit" variant="primary" size="lg" block icon={KeyRound} loading={busy}>
            Kích hoạt
          </Button>

          {license && (
            <p className="activation__device">
              Mã máy: <span className="mono">{license.deviceId.slice(0, 8)}</span> · cần Internet khi kích hoạt, sau đó dùng được offline
            </p>
          )}
          {error && (
            <button type="button" className="activation__link" onClick={() => void exportLogs()}>
              Kích hoạt không được? Xuất log gửi hỗ trợ
            </button>
          )}
          {error && <SupportLine support={support} />}
        </Stack>
      </form>
    </div>
  );
}
