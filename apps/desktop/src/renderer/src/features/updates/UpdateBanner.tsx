import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, useToast } from '@pos/ui';
import { useUpdateState } from '../../hooks/useUpdateState';
import '../license/license.css';

/** Dải báo đã tải xong bản mới: tự cài khi đóng app, hoặc "Cài ngay" (main chặn khi đang có đơn dở). */
export function UpdateBanner() {
  const toast = useToast();
  const [state] = useUpdateState();
  const [busy, setBusy] = useState(false);
  if (state?.status !== 'ready') return null;

  const install = async () => {
    setBusy(true);
    try {
      await window.pos.update.installNow();
    } catch (err) {
      toast.error('Chưa cài được', (err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="expiry-banner expiry-banner--info" role="status">
      <Download size={17} />
      <span className="expiry-banner__text">Đã tải bản mới {state.version} — tự cài khi đóng app.</span>
      <Button size="sm" variant="primary" loading={busy} onClick={() => void install()}>
        Cài ngay
      </Button>
    </div>
  );
}
