import { useEffect, useState } from 'react';
import { FileText, FolderOpen, LifeBuoy, ShieldCheck } from 'lucide-react';
import type { AutoBackupStatus } from '@shared/ipc';
import { Alert, Badge, Button, Card, Row, Stack, useToast } from '@pos/ui';
import { formatDateTime } from '../../lib/format';

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Sao lưu tự động hằng ngày trên máy + xuất log lỗi gửi hỗ trợ. */
export function OpsCard() {
  const toast = useToast();
  const [s, setS] = useState<AutoBackupStatus | null>(null);
  const [busy, setBusy] = useState<'backup' | 'logs' | null>(null);

  useEffect(() => {
    void window.pos.ops.backupStatus().then(setS);
  }, []);

  const backupNow = async () => {
    setBusy('backup');
    try {
      setS(await window.pos.ops.backupNow());
      toast.success('Đã sao lưu', 'Bản sao lưu hôm nay đã được cập nhật');
    } catch (e) {
      toast.error('Sao lưu thất bại', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const exportLogs = async () => {
    setBusy('logs');
    try {
      const res = await window.pos.ops.exportLogs();
      if (!res.path) return;
      toast.success('Đã xuất log', 'Gửi file này qua Zalo cho bộ phận hỗ trợ');
      void window.pos.data.showInFolder(res.path);
    } catch (e) {
      toast.error('Xuất log thất bại', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const openFolder = () => window.pos.ops.openBackupFolder().catch((e: Error) => toast.error('Không mở được thư mục', e.message));

  if (!s) return null;
  return (
    <Card
      title={
        <span className="row">
          <LifeBuoy size={18} /> Sao lưu tự động & hỗ trợ
        </span>
      }
      description={`Mỗi ngày tự sao lưu dữ liệu một lần trên máy này, giữ ${s.keep} ngày gần nhất`}
    >
      <Stack gap={12}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <Badge tone={s.lastError ? 'warning' : s.count ? 'success' : 'neutral'} icon={ShieldCheck}>
            {s.lastError ? 'Lỗi sao lưu' : s.count ? `${s.count}/${s.keep} bản` : 'Chưa có bản nào'}
          </Badge>
          <span className="muted" style={{ fontSize: 13 }}>
            Gần nhất: {s.lastAt ? `${formatDateTime(s.lastAt)} · ${formatSize(s.lastSize ?? 0)}` : 'chưa sao lưu'}
          </span>
        </div>
        {s.lastError && <Alert tone="warning">Lần sao lưu gần nhất bị lỗi: {s.lastError}</Alert>}
        <Row gap={10} style={{ flexWrap: 'wrap' }}>
          <Button icon={ShieldCheck} loading={busy === 'backup'} disabled={!!busy} onClick={() => void backupNow()}>
            Sao lưu ngay
          </Button>
          <Button icon={FolderOpen} onClick={() => void openFolder()}>
            Mở thư mục sao lưu
          </Button>
          <Button icon={FileText} loading={busy === 'logs'} disabled={!!busy} onClick={() => void exportLogs()}>
            Xuất log gửi hỗ trợ
          </Button>
        </Row>
        <p className="muted" style={{ fontSize: 13 }}>
          Bản sao lưu nằm trên cùng ổ cứng với dữ liệu — hỏng ổ là mất cả hai. Định kỳ dùng “Sao lưu dữ liệu (.sqlite)” ở trên để chép ra USB / Google Drive.
        </p>
      </Stack>
    </Card>
  );
}
