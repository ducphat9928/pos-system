import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Field, Modal, Stack, Textarea, useToast } from '@pos/ui';
import { useLicense } from '../../hooks/useLicense';
import { formatDateTime } from '../../lib/format';

/** Dán mã mở khoá khẩn cấp 72 giờ mà quản trị viên gửi (Zalo/điện thoại). Kiểm chữ ký offline. */
export function UnlockModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { applyUnlock } = useLicense();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    setError(null);
    if (!code.trim()) return setCodeError('Dán mã mở khoá vào đây');
    setBusy(true);
    try {
      await applyUnlock(code);
      const s = await window.pos.license.get();
      toast.success('Đã mở khoá', s.status === 'active' && s.unlockUntil ? `Dùng được đến ${formatDateTime(s.unlockUntil)}` : undefined);
      onClose();
    } catch (e) {
      const msg = (e as Error).message;
      // Mã sai / hết hạn / không dành cho shop này → báo dưới ô mã
      if (/^Mã/.test(msg)) setCodeError(msg);
      else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Nhập mã mở khoá"
      subtitle="Mã khẩn cấp do bên cung cấp phần mềm gửi — dùng được 72 giờ"
      size="sm"
      onClose={onClose}
      onSubmit={() => void submit()}
      dismissable={false}
      footer={
        <>
          <Button onClick={onClose}>Huỷ</Button>
          <Button type="submit" variant="primary" icon={KeyRound} loading={busy}>
            Mở khoá
          </Button>
        </>
      }
    >
      <Stack gap={12}>
        <Field label="Mã mở khoá" required error={codeError}>
          <Textarea
            autoFocus
            rows={5}
            className="mono"
            style={{ fontSize: 12, wordBreak: 'break-all' }}
            placeholder="Dán toàn bộ mã vào đây"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeError(null);
            }}
          />
        </Field>
        {error && <Alert>{error}</Alert>}
      </Stack>
    </Modal>
  );
}
