import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Badge, PageHeader, TableWrap } from '@pos/ui';
import { backend, backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { Pagination } from '../Pagination';
import { NotificationFilter, RetryButton } from './NotificationControls';

export const metadata: Metadata = { title: 'Tin nhắn' };

type Status = 'queued' | 'sent' | 'failed' | 'skipped';

interface Notification {
  id: string;
  channel: 'zns' | 'sms';
  template: 'renewal_reminder' | 'payment_thanks' | 'overdue' | 'data_purge';
  phone: string | null;
  preview: string;
  status: Status;
  attempts: number;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
}

const TEMPLATE = { renewal_reminder: 'Nhắc gia hạn', payment_thanks: 'Cảm ơn thanh toán', overdue: 'Báo quá hạn', data_purge: 'Báo sắp xoá dữ liệu' } as const;
const STATUS: Record<Status, { label: string; tone: 'neutral' | 'primary' | 'success' | 'danger' }> = {
  queued: { label: 'Chờ gửi', tone: 'primary' },
  sent: { label: 'Đã gửi', tone: 'success' },
  failed: { label: 'Lỗi', tone: 'danger' },
  skipped: { label: 'Bỏ qua', tone: 'neutral' },
};
const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { status = '', page } = await searchParams;
  const pg = await paging(page);
  const [{ data: rows, total }, cfg] = await Promise.all([
    backendList<Notification[]>(`/admin/notifications?${status in STATUS ? `status=${status}&` : ''}${pg.query}`),
    backend<{ configured: boolean; sms: boolean; templates: Record<string, boolean> }>('/admin/notifications/config'),
  ]);
  const missing = Object.entries(cfg.templates)
    .filter(([, ok]) => !ok)
    .map(([k]) => TEMPLATE[k as keyof typeof TEMPLATE]);

  return (
    <div className="page">
      <PageHeader title="Tin nhắn" subtitle="Zalo ZNS tới chủ shop (dự phòng SMS): nhắc gia hạn trước 7 ngày, cảm ơn thanh toán, báo quá hạn" actions={<NotificationFilter value={status as Status | ''} />} />
      {!cfg.configured ? (
        <Alert tone="info" className="mb">
          Chưa cấu hình Zalo ZNS — {cfg.sms ? 'tin được gửi bằng SMS (eSMS).' : 'tin được ghi lại ở đây (trạng thái “Bỏ qua”) nhưng chưa gửi.'} Cấu hình trong <span className="mono">apps/backend/.env</span>:{' '}
          <span className="mono">ZALO_APP_ID</span>, <span className="mono">ZALO_APP_SECRET</span>, <span className="mono">ZALO_REFRESH_TOKEN</span> và ID mẫu ZNS đã duyệt.
        </Alert>
      ) : (
        missing.length > 0 && (
          <Alert tone="warning" className="mb">
            Chưa có ID mẫu ZNS cho: {missing.join(', ')}{cfg.sms ? ' — các tin này gửi bằng SMS.' : '.'}
          </Alert>
        )
      )}
      {!cfg.sms && (
        <Alert tone="info" className="mb">
          Chưa cấu hình SMS dự phòng (eSMS.vn): tin Zalo lỗi sẽ không được gửi lại bằng SMS. Điền <span className="mono">ESMS_API_KEY</span>,{' '}
          <span className="mono">ESMS_SECRET_KEY</span>, <span className="mono">ESMS_BRANDNAME</span> trong <span className="mono">apps/backend/.env</span>.
        </Alert>
      )}
      <TableWrap>
        {rows.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            Chưa có tin nhắn.
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Cửa hàng</th>
                <th>Loại</th>
                <th>Nội dung</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <td className="nowrap muted">{dateTime.format(new Date(n.createdAt))}</td>
                  <td>
                    <Link href={`/admin/tenants/${n.tenantId}`}>{n.tenantName}</Link>
                    <div className="cell-sub mono">{n.phone ?? 'chưa có SĐT'}</div>
                  </td>
                  <td className="nowrap">
                    {TEMPLATE[n.template]}
                    <div className="cell-sub">{n.channel === 'sms' ? 'SMS' : 'Zalo ZNS'}</div>
                  </td>
                  <td style={{ maxWidth: 420, fontSize: 13 }}>{n.preview}</td>
                  <td>
                    <Badge tone={STATUS[n.status].tone}>{STATUS[n.status].label}</Badge>
                    {n.error && <div className="cell-sub">{n.error}</div>}
                    {n.sentAt && <div className="cell-sub">{dateTime.format(new Date(n.sentAt))}</div>}
                  </td>
                  <td>{(n.status === 'failed' || n.status === 'skipped') && <RetryButton id={n.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pagination page={pg.page} size={pg.size} total={total} />
    </div>
  );
}
