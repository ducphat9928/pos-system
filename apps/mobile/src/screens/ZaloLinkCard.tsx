import { useEffect, useState } from 'react';
import { Button, Card, Stack, useToast } from '@pos/ui';
import { pos } from '../api';
import { returnUrl } from '../zalo';

/** Tab Thêm: liên kết Zalo cho người đang đăng nhập máy này (lần sau đăng nhập máy mới chỉ cần bấm Zalo). */
export function ZaloLinkCard({ serverUrl }: { serverUrl: string }) {
  const toast = useToast();
  const [status, setStatus] = useState<{ linked: boolean; name?: string | null } | null | 'off'>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`${serverUrl.replace(/\/+$/, '')}/auth/zalo/apps`)
      .then((r) => (r.ok ? (r.json() as Promise<{ pos?: boolean }>) : null))
      .then(async (apps) => {
        if (!apps?.pos) return !cancelled && setStatus('off');
        const s = await pos.license.zaloLinkStatus();
        if (!cancelled) setStatus(s);
      })
      .catch(() => !cancelled && setStatus('off'));
    return () => {
      cancelled = true;
    };
  }, [serverUrl]);

  if (status === null || status === 'off') return null;

  async function link() {
    setBusy(true);
    try {
      location.href = await pos.license.zaloLinkUrl(returnUrl());
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  async function unlink() {
    setBusy(true);
    try {
      await pos.license.zaloUnlink();
      setStatus({ linked: false });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Đăng nhập bằng Zalo">
      <Stack gap={8}>
        {status.linked ? (
          <>
            <div>
              Đã liên kết Zalo <b>{status.name ?? ''}</b>
            </div>
            <Button variant="danger-ghost" size="sm" loading={busy} onClick={() => void unlink()}>
              Gỡ liên kết
            </Button>
          </>
        ) : (
          <>
            <p className="m-muted m-small" style={{ margin: 0 }}>
              Liên kết một lần — đăng nhập máy khác chỉ cần bấm “Đăng nhập bằng Zalo”, không phải nhớ mật khẩu.
            </p>
            <Button variant="secondary" loading={busy} onClick={() => void link()}>
              <span className="m-zalo-mark" aria-hidden>
                Z
              </span>
              Liên kết Zalo
            </Button>
          </>
        )}
      </Stack>
    </Card>
  );
}
