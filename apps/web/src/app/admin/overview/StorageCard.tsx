import Link from 'next/link';
import { Card, Stat, TableWrap } from '@pos/ui';

export interface StorageReport {
  computedAt: string;
  database: { bytes: number; syncBytes: number; syncRows: number; archiveBytes: number };
  uploads: { bytes: number; files: number };
  disk: { totalBytes: number; freeBytes: number } | null;
  topTenants: { tenantId: string; code: string; name: string; rows: number; bytes: number }[];
  warnings: string[];
}

const time = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'short', dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('vi-VN', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

/** Dung lượng máy chủ (GET /admin/storage, tính lại mỗi 30 phút) — để biết trước khi nào cần nâng ổ đĩa. */
export function StorageCard({ s }: { s: StorageReport }) {
  const usedPct = s.disk && s.disk.totalBytes ? Math.round(((s.disk.totalBytes - s.disk.freeBytes) / s.disk.totalBytes) * 100) : null;
  return (
    <Card title="Dung lượng máy chủ" description={`Cập nhật ${time.format(new Date(s.computedAt))} · tự tính lại mỗi 30 phút`}>
      <div className="overview-grid" style={{ marginBottom: 16 }}>
        <Stat
          label="Ổ đĩa"
          value={usedPct === null ? '—' : `${usedPct}% đã dùng`}
          hint={s.disk ? `Còn trống ${formatBytes(s.disk.freeBytes)} / ${formatBytes(s.disk.totalBytes)}` : 'Không đo được'}
        />
        <Stat label="Database" value={formatBytes(s.database.bytes)} hint={`Lưu trữ lạnh ${formatBytes(s.database.archiveBytes)}`} />
        <Stat label="Dữ liệu đồng bộ" value={formatBytes(s.database.syncBytes)} hint={`~${s.database.syncRows.toLocaleString('vi-VN')} dòng`} />
        <Stat label="Ảnh tải lên" value={formatBytes(s.uploads.bytes)} hint={`${s.uploads.files.toLocaleString('vi-VN')} file`} />
      </div>
      {s.topTenants.length > 0 && (
        <TableWrap>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Shop dùng nhiều dữ liệu nhất</th>
                <th className="num">Số dòng</th>
                <th className="num">Dung lượng</th>
              </tr>
            </thead>
            <tbody>
              {s.topTenants.map((t) => (
                <tr key={t.tenantId}>
                  <td>
                    <Link href={`/admin/tenants/${t.tenantId}`}>{t.name}</Link> <span className="muted mono">{t.code}</span>
                  </td>
                  <td className="num">{t.rows.toLocaleString('vi-VN')}</td>
                  <td className="num">{formatBytes(t.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}
