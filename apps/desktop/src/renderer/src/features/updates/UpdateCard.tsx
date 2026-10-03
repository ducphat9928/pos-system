import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, Stack, useToast } from '@pos/ui';
import { useUpdateState } from '../../hooks/useUpdateState';
import { formatDateTime } from '../../lib/format';

/** Phiên bản app + kiểm / cài bản cập nhật (Cài đặt). */
export function UpdateCard() {
  const toast = useToast();
  const [s, setS] = useUpdateState();
  const [busy, setBusy] = useState(false);
  if (!s) return null;

  const check = async () => {
    setBusy(true);
    try {
      const r = await window.pos.update.check();
      setS(r);
      if (r.blocked) toast.error('Không kiểm được', r.blocked);
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    try {
      await window.pos.update.installNow();
    } catch (err) {
      toast.error('Chưa cài được', (err as Error).message);
    }
  };

  const badge = {
    disabled: { tone: 'neutral', label: 'Bản chạy thử' },
    idle: { tone: 'success', label: 'Đang dùng bản mới nhất' },
    checking: { tone: 'primary', label: 'Đang kiểm tra…' },
    downloading: { tone: 'primary', label: `Đang tải ${s.version} (${s.percent}%)` },
    ready: { tone: 'warning', label: `Có bản ${s.version}` },
    error: { tone: 'warning', label: 'Lỗi kiểm tra' },
  }[s.status] as { tone: 'neutral' | 'success' | 'primary' | 'warning'; label: string };

  return (
    <Card
      title={
        <span className="row">
          <Download size={18} /> Phiên bản
        </span>
      }
      description="App tự kiểm bản mới lúc mở và mỗi 6 giờ, tải nền rồi cài khi đóng app"
      actions={
        s.status === 'ready' ? (
          <Button size="sm" variant="primary" onClick={() => void install()}>
            Cài ngay
          </Button>
        ) : (
          <Button size="sm" icon={RefreshCw} loading={busy || s.status === 'checking'} disabled={s.status === 'disabled' || s.status === 'downloading'} onClick={() => void check()}>
            Kiểm tra cập nhật
          </Button>
        )
      }
    >
      <Stack gap={12}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="mono">v{s.currentVersion}</span>
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {s.lastCheckAt && <span className="muted" style={{ fontSize: 13 }}>Kiểm lần cuối: {formatDateTime(s.lastCheckAt)}</span>}
        </div>
        {s.blocked && <Alert tone="info">{s.blocked}.</Alert>}
        {s.status === 'error' && s.error && <Alert tone="info">{s.error}.</Alert>}
      </Stack>
    </Card>
  );
}
