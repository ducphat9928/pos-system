import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, PageHeader, Stat, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { TENANT_STATUS, type TenantStatus } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from '../tenants/ClickableRow';
import { PaymentStatsFilters } from './PaymentStatsFilters';
import { METHODS, SORTS, type MethodKey, type PaymentFilterState, type RangeKey, type SortKey } from './options';

export const metadata: Metadata = { title: 'Thống kê thanh toán' };

interface Row {
  tenantId: string;
  code: string;
  name: string;
  phone: string | null;
  status: TenantStatus;
  planName: string | null;
  count: number;
  amount: number;
  allCount: number;
  allAmount: number;
  share: number | null;
  lastAt: string | null;
}

interface Stats {
  plans: { code: string; name: string }[];
  summary: { shops: number; count: number; amount: number };
  rows: Row[];
}

const dateTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

/** Ngày hôm nay theo giờ Việt Nam. */
function vnToday(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function rangeOf(key: RangeKey): { from: string; to: string } {
  const today = vnToday();
  const back = (n: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return ymd(d);
  };
  if (key === 'today') return { from: ymd(today), to: ymd(today) };
  if (key === '7d') return { from: back(6), to: ymd(today) };
  if (key === 'month')
    return {
      from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: ymd(today),
    };
  if (key === 'lastMonth')
    return {
      from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)),
    };
  return { from: back(29), to: ymd(today) };
}

export default async function PaymentStatsPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string;
    from?: string;
    to?: string;
    method?: string;
    plan?: string;
    search?: string;
    min?: string;
    sort?: string;
    page?: string;
  }>;
}) {
  const sp = await searchParams;
  const custom = isDay(sp.from) && isDay(sp.to) && sp.from <= sp.to;
  const range: RangeKey = custom ? 'custom' : ((['today', '7d', 'month', 'lastMonth'] as const).find((k) => k === sp.range) ?? '30d');
  const { from, to } = custom ? { from: sp.from!, to: sp.to! } : rangeOf(range);
  const f: PaymentFilterState = {
    range,
    from,
    to,
    method: sp.method && sp.method in METHODS ? (sp.method as MethodKey) : 'vietqr',
    plan: sp.plan?.trim() ?? '',
    search: sp.search?.trim() ?? '',
    min: Math.max(1, Math.floor(Number(sp.min)) || 1),
    sort: sp.sort && sp.sort in SORTS ? (sp.sort as SortKey) : 'count',
  };

  const qs = new URLSearchParams({
    from,
    to,
    method: f.method,
    minCount: String(f.min),
    sort: f.sort,
  });
  if (f.plan) qs.set('plan', f.plan);
  if (f.search) qs.set('search', f.search);
  const pg = await paging(sp.page);
  const { data, total } = await backendList<Stats>(`/admin/payment-stats?${qs}&${pg.query}`);
  const label = METHODS[f.method];
  const filtered = !!(f.plan || f.search || f.min > 1);

  return (
    <div className="page">
      <PageHeader title="Thống kê thanh toán" subtitle="Shop có nhiều lượt thanh toán nhất theo hình thức — từ dữ liệu máy POS đã đồng bộ cloud" />
      <PaymentStatsFilters value={f} plans={data.plans} />
      <div className="overview-grid" style={{ marginBottom: 16 }}>
        <Stat label="Số shop" value={data.summary.shops.toLocaleString('vi-VN')} hint={f.min > 1 ? `Có từ ${f.min} lượt trở lên` : undefined} />
        <Stat label={`Lượt thanh toán · ${label}`} value={data.summary.count.toLocaleString('vi-VN')} />
        <Stat label={`Số tiền · ${label}`} value={`${formatVnd(data.summary.amount)}đ`} />
      </div>
      <TableWrap>
        {data.rows.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {filtered ? 'Không có shop khớp bộ lọc.' : 'Chưa có lượt thanh toán nào trong khoảng này (chỉ tính shop bật đồng bộ cloud).'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th style={{ width: 48 }}>#</th>
                <th>Cửa hàng</th>
                <th>Gói</th>
                <th style={{ textAlign: 'right' }}>Số lượt</th>
                <th style={{ textAlign: 'right' }}>Số tiền</th>
                {f.method !== 'all' && <th style={{ textAlign: 'right' }}>Tỉ lệ lượt</th>}
                <th>Lần gần nhất</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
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
                  <td className="cell-sub">{r.planName ?? '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{r.count.toLocaleString('vi-VN')}</td>
                  <td style={{ textAlign: 'right' }}>{formatVnd(r.amount)}đ</td>
                  {f.method !== 'all' && (
                    <td style={{ textAlign: 'right' }}>
                      {r.share ?? 0}%<div className="cell-sub">/ {r.allCount.toLocaleString('vi-VN')} lượt</div>
                    </td>
                  )}
                  <td className="cell-sub nowrap">{r.lastAt ? dateTime.format(new Date(r.lastAt)) : '—'}</td>
                  <td>
                    <Badge tone={TENANT_STATUS[r.status].tone}>{TENANT_STATUS[r.status].label}</Badge>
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
