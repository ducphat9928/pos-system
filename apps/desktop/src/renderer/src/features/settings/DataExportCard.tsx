import { useState } from 'react';
import { DatabaseBackup, FileSpreadsheet, FolderOpen } from 'lucide-react';
import type { ExportResult } from '@shared/ipc';
import { Alert, Button, Card, Row, Stack, useToast } from '../../ui';

/** Xuất Excel / sao lưu DB — luôn dùng được, kể cả khi hết hạn gói (dữ liệu thuộc về shop). */
export function DataExportCard() {
  const toast = useToast();
  const [busy, setBusy] = useState<'excel' | 'backup' | null>(null);
  const [last, setLast] = useState<ExportResult | null>(null);

  const run = async (kind: 'excel' | 'backup') => {
    setBusy(kind);
    try {
      const res = kind === 'excel' ? await window.pos.data.exportExcel() : await window.pos.data.backupDatabase();
      if (!res.path) return; // bấm Huỷ ở hộp thoại lưu
      setLast(res);
      toast.success(kind === 'excel' ? 'Đã xuất file Excel' : 'Đã sao lưu dữ liệu', res.path.split(/[\\/]/).pop());
    } catch (e) {
      toast.error(kind === 'excel' ? 'Xuất Excel thất bại' : 'Sao lưu thất bại', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <DatabaseBackup size={18} /> Xuất & sao lưu dữ liệu
        </span>
      }
      description="Dữ liệu là của cửa hàng — xuất được bất cứ lúc nào"
    >
      <Stack gap={14}>
        <Row gap={10} style={{ flexWrap: 'wrap' }}>
          <Button icon={FileSpreadsheet} loading={busy === 'excel'} disabled={!!busy} onClick={() => void run('excel')}>
            Xuất Excel toàn bộ dữ liệu
          </Button>
          <Button icon={DatabaseBackup} loading={busy === 'backup'} disabled={!!busy} onClick={() => void run('backup')}>
            Sao lưu dữ liệu (.sqlite)
          </Button>
        </Row>
        <p className="muted" style={{ fontSize: 13 }}>
          Excel gồm các sheet: Sản phẩm, Serial, Khách hàng, Đơn hàng, Chi tiết đơn, Thu chi, Lịch sử kho. File sao lưu chứa toàn bộ dữ liệu —
          nên chép ra USB hoặc Google Drive định kỳ.
        </p>
        {last?.path && (
          <Alert tone="success">
            <Stack gap={6}>
              <span className="mono" style={{ wordBreak: 'break-all' }}>
                {last.path}
              </span>
              {last.counts && (
                <span>
                  {Object.entries(last.counts)
                    .map(([sheet, n]) => `${sheet}: ${n}`)
                    .join(' · ')}
                </span>
              )}
              <div>
                <Button size="sm" icon={FolderOpen} onClick={() => void window.pos.data.showInFolder(last.path!)}>
                  Mở thư mục
                </Button>
              </div>
            </Stack>
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
