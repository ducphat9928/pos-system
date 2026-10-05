import { useState } from 'react';
import { KeyRound, Server, ShieldX } from 'lucide-react';
import { BRAND } from '@pos/shared-types';
import { Alert, BrandMark, Button, Field, Input, Stack } from '@pos/ui';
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
    setBusy(true);
    setError(null);
    try {
      await activate(code, server);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="activation">
      <form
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
          <Field label="Mã kích hoạt">
            <Input
              autoFocus
              size="lg"
              icon={KeyRound}
              className="mono activation__code"
              placeholder="MINHPHAT-7K2Q9X"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </Field>

          {showServer ? (
            <Field label="Địa chỉ máy chủ" hint="Chỉ đổi khi nhà cung cấp hướng dẫn">
              <Input icon={Server} className="mono" value={server} onChange={(e) => setServer(e.target.value)} />
            </Field>
          ) : (
            <button type="button" className="activation__link" onClick={() => setShowServer(true)}>
              Máy chủ: {server || 'mặc định'} · đổi
            </button>
          )}

          <Button type="submit" variant="primary" size="lg" block icon={KeyRound} loading={busy} disabled={code.trim().length < 5}>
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
