import type { Metadata } from 'next';
import Link from 'next/link';
import { INCIDENT_CATEGORY, INCIDENT_STATUS, type IncidentStatus } from '@pos/shared-types';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { INCIDENT_SOURCE, type AdminIncident } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from '../tenants/ClickableRow';
import { IncidentFilters } from './IncidentFilters';

export const metadata: Metadata = { title: 'Sự cố' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string; page?: string }> }) {
  const { status = '', search = '', page } = await searchParams;
  const qs = new URLSearchParams();
  if (status in INCIDENT_STATUS) qs.set('status', status);
  if (search.trim()) qs.set('search', search.trim());
  const pg = await paging(page);
  const {
    data: { rows, counts },
    total,
  } = await backendList<{ rows: AdminIncident[]; counts: Partial<Record<IncidentStatus, number>> }>(`/admin/incidents?${qs}&${pg.query}`);
  const open = (counts.new ?? 0) + (counts.in_progress ?? 0);

  return (
    <div className="page">
      <PageHeader title="Sự cố" subtitle={`Chủ shop báo từ Cổng chủ cửa hàng / app bán hàng — ${open} sự cố chưa xử lý xong`} />
      <IncidentFilters status={(status in INCIDENT_STATUS ? status : '') as IncidentStatus | ''} search={search} counts={counts} />
      <TableWrap>
        {rows.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {qs.size ? 'Không có sự cố khớp bộ lọc.' : 'Chưa có sự cố nào.'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mã / thời gian</th>
                <th>Cửa hàng</th>
                <th>Sự cố</th>
                <th>Từ</th>
                <th>Phụ trách</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <ClickableRow key={i.id} href={`/admin/incidents/${i.id}`}>
                  <td className="nowrap">
                    <Link href={`/admin/incidents/${i.id}`} className="row-link mono" style={{ fontWeight: 600 }}>
                      {i.code}
                    </Link>
                    <div className="cell-sub">{dateTime.format(new Date(i.createdAt))}</div>
                  </td>
                  <td>
                    {i.tenantName ?? '—'}
                    <div className="cell-sub mono">
                      {i.tenantCode}
                      {i.contactPhone && ` · ${i.contactPhone}`}
                    </div>
                  </td>
                  <td style={{ maxWidth: 380 }}>
                    <b>{INCIDENT_CATEGORY[i.category]}</b> {i.severity === 'urgent' && <Badge tone="danger">Khẩn cấp</Badge>}
                    <div className="cell-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {i.description}
                    </div>
                  </td>
                  <td className="cell-sub">{INCIDENT_SOURCE[i.source]}</td>
                  <td className="cell-sub">{i.assignedName ?? '—'}</td>
                  <td>
                    <Badge tone={INCIDENT_STATUS[i.status].tone}>{INCIDENT_STATUS[i.status].label}</Badge>
                  </td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pagination page={pg.page} size={pg.size} total={total} />
    </div>
  );
}
