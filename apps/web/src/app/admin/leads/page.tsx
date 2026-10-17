import type { Metadata } from 'next';
import Link from 'next/link';
import { SHOP_TYPES, type ShopType } from '@pos/shared-types';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { LEAD_NEED, LEAD_STATUS, type Lead, type LeadStatus } from '@/lib/types';
import { ClickableRow } from '../tenants/ClickableRow';
import { Pagination } from '../Pagination';
import { LeadFilters } from './LeadFilters';

export const metadata: Metadata = { title: 'Khách đăng ký' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string; page?: string }> }) {
  const { status = '', search = '', page } = await searchParams;
  const qs = new URLSearchParams();
  if (status in LEAD_STATUS) qs.set('status', status);
  if (search.trim()) qs.set('search', search.trim());
  const pg = await paging(page);
  const {
    data: { rows, counts },
    total,
  } = await backendList<{ rows: Lead[]; counts: Partial<Record<LeadStatus, number>> }>(`/admin/leads?${qs}&${pg.query}`);

  return (
    <div className="page">
      <PageHeader
        title="Khách đăng ký"
        subtitle={`Từ form "Dùng thử / Nhận báo giá" trên trang giới thiệu — ${counts.new ?? 0} khách mới chưa liên hệ`}
      />
      <LeadFilters status={(status in LEAD_STATUS ? status : '') as LeadStatus | ''} search={search} counts={counts} />
      <TableWrap>
        {rows.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {qs.size ? 'Không có khách khớp bộ lọc.' : 'Chưa có khách đăng ký. Form nằm ở cuối mỗi trang giới thiệu (mục "Dùng thử miễn phí").'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Khách</th>
                <th>Cửa hàng</th>
                <th>Địa chỉ</th>
                <th>Nhu cầu</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const type = l.shopType && l.shopType in SHOP_TYPES ? SHOP_TYPES[l.shopType as ShopType] : null;
                return (
                  <ClickableRow key={l.id} href={`/admin/leads/${l.id}`}>
                    <td className="nowrap">{dateTime.format(new Date(l.createdAt))}</td>
                    <td>
                      <Link href={`/admin/leads/${l.id}`} className="row-link" style={{ fontWeight: 600 }}>
                        {l.name}
                      </Link>
                      <div className="cell-sub mono">
                        {l.phone}
                        {l.otherCount > 0 && ` · gửi ${l.otherCount + 1} lần`}
                      </div>
                    </td>
                    <td>
                      {l.shopName ?? <span className="muted">—</span>}
                      {type && (
                        <div className="cell-sub">
                          {type.emoji} {type.label}
                        </div>
                      )}
                    </td>
                    <td className="cell-sub" style={{ maxWidth: 260 }}>
                      {l.address ?? '—'}
                    </td>
                    <td>
                      {LEAD_NEED[l.need]}
                      {l.message && (
                        <div className="cell-sub" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {l.message}
                        </div>
                      )}
                    </td>
                    <td>
                      <Badge tone={LEAD_STATUS[l.status].tone}>{LEAD_STATUS[l.status].label}</Badge>
                      {l.tenantCode && <div className="cell-sub mono">→ {l.tenantCode}</div>}
                    </td>
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pagination page={pg.page} size={pg.size} total={total} />
    </div>
  );
}
