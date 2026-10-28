import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Badge, PageHeader, Stat, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backendList } from '@/lib/backend';
import { USAGE_RANGES, usageRange, type UsageGroup, type UsagePoint, type UsageRangeKey, type UsageRow } from '@/lib/bank-usage';
import { paging } from '@/lib/paging';
import { BANK_BILLING_MODE, BANK_SOURCE, TENANT_STATUS, type TenantStatus } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from '../tenants/ClickableRow';
import { BankUsageFilters, type UsageFilterState } from './BankUsageFilters';
import { UsageTable } from './UsageTable';

export const metadata: Metadata = { title: 'Thống kê lượt loa' };

interface Usage {
  summary: { shops: number; uses: number; amount: number };
  series: UsagePoint[];
  rows: UsageRow[];
}

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const GROUPS: UsageGroup[] = ['day', 'week', 'month'];
/** Xem theo ngày tối đa 1 năm (giới hạn backend). */
const DAY_LIMIT = 366 * 86_400_000;

/** Phí ước tính trong khoảng đang xem theo cài đặt hiện tại: theo lượt = lượt × đơn giá; theo tháng = giá trọn gói / tháng. */
function feeText(r: UsageRow): string {
  if (r.mode === 'per_use') return `${formatVnd(r.uses * r.perUseFee)}đ`;
  if (r.mode === 'monthly') return `${formatVnd(r.monthlyFee)}đ/tháng`;
  return '—';
}

export default async function BankUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; group?: string; search?: string; sort?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const custom = isDay(sp.from) && isDay(sp.to) && sp.from <= sp.to;
  const range: UsageRangeKey = custom ? 'custom' : (USAGE_RANGES.find((r) => r.id === sp.range && r.id !== 'custom')?.id ?? '30d');
  const { from, to } = custom ? { from: sp.from!, to: sp.to! } : usageRange(range as Exclude<UsageRangeKey, 'custom'>);
  let group: UsageGroup = GROUPS.find((g) => g === sp.group) ?? 'day';
  const tooLongForDays = group === 'day' && Date.parse(to) - Date.parse(from) > DAY_LIMIT;
  if (tooLongForDays) group = 'week';
  const f: UsageFilterState = { range, from, to, group, search: sp.search?.trim() ?? '', sort: sp.sort === 'amount' ? 'amount' : 'uses' };

  const qs = new URLSearchParams({ from, to, group, sort: f.sort });
  if (f.search) qs.set('search', f.search);
  const pg = await paging(sp.page);
  const { data, total } = await backendList<Usage>(`/admin/bank-usage?${qs}&${pg.query}`);

  return (
    <div className="page">
      <PageHeader
        title="Thống kê lượt loa"
        subtitle="Lượt tiền vào tài khoản bán hàng của shop (SePay / thông báo MB) — mỗi giao dịch một lượt, cũng là lượt tính phí loa đọc tiền"
      />
      <BankUsageFilters value={f} />
      {tooLongForDays && (
        <Alert tone="info" className="mb">
          Khoảng dài hơn 1 năm — đang gộp theo tuần.
        </Alert>
      )}
      <div className="overview-grid" style={{ marginBottom: 16 }}>
        <Stat label="Số shop có tiền vào" value={data.summary.shops.toLocaleString('vi-VN')} />
        <Stat label="Tổng lượt" value={data.summary.uses.toLocaleString('vi-VN')} />
        <Stat label="Tổng tiền vào" value={`${formatVnd(data.summary.amount)}đ`} />
      </div>

      <h3 style={{ margin: '0 0 8px' }}>Theo {group === 'day' ? 'ngày' : group === 'week' ? 'tuần' : 'tháng'}{f.search && ' (mọi shop)'}</h3>
      <div style={{ marginBottom: 20 }}>
        <UsageTable points={data.series} group={group} maxHeight={420} />
      </div>

      <h3 style={{ margin: '0 0 8px' }}>Theo cửa hàng</h3>
      <TableWrap>
        {data.rows.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {f.search ? 'Không có shop khớp bộ lọc.' : 'Chưa có lượt tiền vào nào trong khoảng này.'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th style={{ width: 48 }}>#</th>
                <th>Cửa hàng</th>
                <th>Nguồn</th>
                <th>Thu phí</th>
                <th style={{ textAlign: 'right' }}>Số lượt</th>
                <th style={{ textAlign: 'right' }}>Tiền vào</th>
                <th style={{ textAlign: 'right' }}>Phí ước tính</th>
                <th>Lần gần nhất</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => {
                const st = TENANT_STATUS[r.status as TenantStatus];
                return (
                  <ClickableRow key={r.tenantId} href={`/admin/tenants/${r.tenantId}`}>
                    <td className="cell-sub">{(pg.page - 1) * pg.size + i + 1}</td>
                    <td>
                      <Link href={`/admin/tenants/${r.tenantId}`} className="row-link" style={{ fontWeight: 600 }}>
                        {r.name}
                      </Link>
                      <div className="cell-sub mono">
                        {r.code}
                        {r.phone && ` · ${r.phone}`}
                      </div>
                    </td>
                    <td className="cell-sub">{r.source ? BANK_SOURCE[r.source] : 'Đã tắt'}</td>
                    <td>{r.mode ? <Badge tone="primary">{BANK_BILLING_MODE[r.mode]}</Badge> : <span className="cell-sub">Chưa thu</span>}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{r.uses.toLocaleString('vi-VN')}</td>
                    <td style={{ textAlign: 'right' }}>{formatVnd(r.amount)}đ</td>
                    <td style={{ textAlign: 'right' }}>{feeText(r)}</td>
                    <td className="cell-sub nowrap">{r.lastAt ? dateTime.format(new Date(r.lastAt)) : '—'}</td>
                    <td>{st ? <Badge tone={st.tone}>{st.label}</Badge> : r.status}</td>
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
