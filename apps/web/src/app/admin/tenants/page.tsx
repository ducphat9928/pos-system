import type { Metadata } from 'next';
import Link from 'next/link';
import { SHOP_SCALES, SHOP_TYPES, type ShopType } from '@pos/shared-types';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { backend, backendList } from '@/lib/backend';
import { isPlanFilter, monthTitle, vnMonthRange, vnMonthStart } from '@/lib/month';
import { paging } from '@/lib/paging';
import { CYCLE_LABEL, TENANT_STATUS, type DeviceModel, type Plan, type Tenant, type TenantStatus } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from './ClickableRow';
import { CreateTenantButton } from './CreateTenantButton';
import { EmptyTenants } from './EmptyTenants';
import { TenantFilters } from './TenantFilters';

export const metadata: Metadata = { title: 'Cửa hàng' };

const dateFmt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

/** Bộ lọc mở từ ô số liệu ở Tổng quan (?view=) — thêm tham số lọc gửi backend. */
const VIEWS = {
  paying: { label: 'shop đang trả phí', apply: (qs: URLSearchParams) => qs.set('paying', '1') },
  new: { label: 'shop mới tháng này', apply: (qs: URLSearchParams) => qs.set('createdFrom', new Date(vnMonthStart()).toISOString()) },
} as const;

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string; type?: string; view?: string; from?: string; plan?: string; page?: string }> }) {
  const { status = '', search = '', type = '', view: viewKey = '', from = '', plan: planParam = '', page } = await searchParams;
  const plan = isPlanFilter(planParam) ? planParam : '';
  const view = viewKey in VIEWS ? VIEWS[viewKey as keyof typeof VIEWS] : null;
  const qs = new URLSearchParams();
  if (status in TENANT_STATUS) qs.set('status', status);
  if (type in SHOP_TYPES) qs.set('shopType', type);
  if (search.trim()) qs.set('search', search.trim());
  const filtered = qs.size > 0 || !!view || !!from || !!plan;
  view?.apply(qs);
  // ?from=YYYY-MM&plan=<id|none> (bấm biểu đồ “Shop mới”): shop tạo từ tháng đó đến nay, theo gói đang dùng
  const fromRange = vnMonthRange(from);
  if (fromRange) qs.set('createdFrom', fromRange.from.toISOString());
  if (plan) qs.set('planId', plan);
  const pg = await paging(page);
  const [{ data: tenants, total }, plans, models] = await Promise.all([
    backendList<Tenant[]>(`/admin/tenants?${qs}&${pg.query}`),
    backend<Plan[]>('/admin/plans'),
    backend<DeviceModel[]>('/admin/device-models'),
  ]);
  const planName = plans.find((p) => p.id === plan)?.name;
  const planLabel = plan === 'none' ? 'chưa đăng ký gói' : planName && `gói ${planName}`;
  const chartFilter = fromRange || plan ? ['shop', fromRange && `tạo từ ${monthTitle(from).toLowerCase()}`, planLabel].filter(Boolean).join(' ') : null;

  return (
    <div className="page">
      <PageHeader title="Cửa hàng" subtitle={`${total} cửa hàng${filtered ? ' (đang lọc)' : ''}`} actions={<CreateTenantButton plans={plans} models={models} />} />
      <TenantFilters status={status as TenantStatus | ''} shopType={type as ShopType | ''} search={search} />
      {chartFilter && (
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13.5 }}>
          Chỉ hiện {chartFilter} (từ Tổng quan) · <Link href="/admin/tenants">Bỏ lọc</Link>
        </p>
      )}
      {view && (
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13.5 }}>
          Chỉ hiện {view.label} (từ Tổng quan) · <Link href="/admin/tenants">Bỏ lọc</Link>
        </p>
      )}

      <TableWrap>
        {tenants.length === 0 ? (
          <EmptyTenants filtered={filtered} />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Cửa hàng</th>
                <th>Loại hình</th>
                <th>Chủ shop</th>
                <th>Gói cước</th>
                <th>Hết hạn</th>
                <th className="num">Máy POS</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <ClickableRow key={t.id} href={`/admin/tenants/${t.id}`}>
                  <td>
                    <Link href={`/admin/tenants/${t.id}`} className="row-link">
                      <div style={{ fontWeight: 600 }}>{t.name}</div>
                      <div className="cell-sub mono">
                        {t.code}
                        {t.province && ` · ${t.province}`}
                      </div>
                    </Link>
                  </td>
                  <td className="nowrap">
                    <span className="shop-type-cell">
                      <span aria-hidden>{SHOP_TYPES[t.shopType].emoji}</span> {SHOP_TYPES[t.shopType].label}
                    </span>
                    <div className="cell-sub">Quy mô {SHOP_SCALES[t.shopScale].label.toLowerCase()}</div>
                  </td>
                  <td>
                    {t.ownerName ?? <span className="muted">—</span>}
                    {t.phone && <div className="cell-sub mono">{t.phone}</div>}
                  </td>
                  <td>
                    {t.planName ? (
                      <>
                        {t.planName}
                        {t.billingCycle && <div className="cell-sub">{CYCLE_LABEL[t.billingCycle]}</div>}
                      </>
                    ) : (
                      <span className="muted">Chưa đăng ký</span>
                    )}
                  </td>
                  <td className="nowrap">{t.periodEnd ? dateFmt.format(new Date(t.periodEnd)) : '—'}</td>
                  <td className="num">{t.posCount}</td>
                  <td>
                    <Badge tone={TENANT_STATUS[t.status].tone}>{TENANT_STATUS[t.status].label}</Badge>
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
