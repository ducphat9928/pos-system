import { useEffect, useState } from 'react';
import { CloudDownload, CloudUpload, RefreshCw } from 'lucide-react';
import type { SyncStatus } from '@shared/ipc';
import { Alert, Badge, Button, Card, Stack, useToast } from '@pos/ui';
import { formatDateTime } from '../../lib/format';

const MERGE_ENTITY: Record<string, string> = { products: 'Sản phẩm', product_serials: 'Serial', customers: 'Khách hàng', categories: 'Danh mục' };

export const RELOAD_CONFIRM = [
  'Xoá dữ liệu bán hàng trên máy này và tải lại từ máy chủ?',
  '',
  'Dùng khi máy hiện lẫn sản phẩm / đơn của cửa hàng khác. Mọi thứ đã đồng bộ nên không mất gì — app sẽ khởi động lại và tải lại trong vài phút.',
].join('\n');

/** Trạng thái đồng bộ dữ liệu máy này lên cloud (để chủ shop xem báo cáo, máy khác của shop dùng chung dữ liệu). */
export function SyncCard() {
  const toast = useToast();
  const [s, setS] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = () => void window.pos.sync.status().then(setS);
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const now = async () => {
    setBusy(true);
    try {
      const r = await window.pos.sync.now();
      setS(r);
      if (r.lastError) toast.error('Chưa đồng bộ được', r.lastError);
      else if (!r.blocked) toast.success('Đã đồng bộ', r.pending ? `Còn ${r.pending} bản ghi` : 'Dữ liệu đã lên cloud đầy đủ');
    } finally {
      setBusy(false);
    }
  };

  // Máy lẫn dữ liệu cửa hàng khác (bản cũ dùng chung file) → bỏ dữ liệu trên máy, kéo lại từ máy chủ. Main tự chặn khi còn dữ liệu chưa đồng bộ.
  const reload = async () => {
    if (!confirm(RELOAD_CONFIRM)) return;
    setBusy(true);
    try {
      await window.pos.sync.reloadFromServer();
      toast.success('Đang khởi động lại để tải dữ liệu…');
    } catch (e) {
      toast.error('Chưa tải lại được', (e as Error).message);
      setBusy(false);
    }
  };

  if (!s) return null;
  const tone = !s.enabled ? 'neutral' : s.blocked || s.lastError ? 'warning' : s.pending ? 'primary' : 'success';
  const label = !s.enabled ? 'Không bật' : s.blocked ? 'Tạm dừng' : s.lastError ? 'Mất kết nối' : s.pending ? `Chờ đẩy ${s.pending}` : 'Đã đồng bộ';

  return (
    <Card
      title={
        <span className="row">
          <CloudUpload size={18} /> Đồng bộ cloud
        </span>
      }
      description="Sao lưu dữ liệu bán hàng lên máy chủ — máy POS khác của shop và cổng chủ shop dùng chung"
      actions={
        <Button size="sm" icon={RefreshCw} loading={busy || s.running} disabled={!s.enabled} onClick={() => void now()}>
          Đồng bộ ngay
        </Button>
      }
    >
      <Stack gap={12}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <Badge tone={tone}>{label}</Badge>
          <span className="muted" style={{ fontSize: 13 }}>
            Lần cuối: {s.lastSyncAt ? formatDateTime(s.lastSyncAt) : 'chưa đồng bộ'}
            {s.enabled && s.pending > 0 && ` · ${s.pending} bản ghi chưa đẩy`}
          </span>
        </div>
        {s.blocked && <Alert tone="warning">{s.blocked}. Dữ liệu trên máy vẫn an toàn và sẽ tự đẩy bù khi gói được gia hạn.</Alert>}
        {s.lastError && !s.blocked && <Alert tone="info">Đang offline ({s.lastError}) — vẫn bán hàng bình thường, có mạng sẽ tự đồng bộ.</Alert>}
        {s.merged > 0 && (
          <Alert tone="info">
            <Stack gap={6}>
              <span>
                Đã gộp {s.merged} bản ghi tạo trùng ở hai máy (giữ bản tạo trước, tồn kho cộng dồn từ cả hai máy). Gần nhất:
              </span>
              <ul className="sync-merges">
                {s.recentMerges.map((m, i) => (
                  <li key={i}>
                    {MERGE_ENTITY[m.entity] ?? m.entity}: <b>{m.label ?? '—'}</b> · <span className="muted">{formatDateTime(m.mergedAt)}</span>
                  </li>
                ))}
              </ul>
            </Stack>
          </Alert>
        )}
        {s.conflicts > 0 && (
          <Alert tone="warning">
            {s.conflicts} bản ghi từ máy khác trùng mã không gộp được (vd trùng mã đơn hàng) nên đã bỏ qua — gửi log cho hỗ trợ để kiểm tra.
          </Alert>
        )}
        {s.enabled && s.lastSyncAt && (
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <Button size="sm" variant="ghost" icon={CloudDownload} disabled={busy || s.running || s.pending > 0} onClick={() => void reload()}>
              Tải lại dữ liệu từ máy chủ
            </Button>
            <span className="muted" style={{ fontSize: 13 }}>
              {s.pending > 0 ? 'Đồng bộ hết trước rồi mới tải lại được.' : 'Khi máy hiện lẫn sản phẩm / đơn của cửa hàng khác.'}
            </span>
          </div>
        )}
      </Stack>
    </Card>
  );
}
