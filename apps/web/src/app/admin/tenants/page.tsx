import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { backend } from '@/lib/backend';
import { CYCLE_LABEL, TENANT_STATUS, type Tenant, type TenantStatus } from '@/lib/types';
import { ClickableRow } from './ClickableRow';
import { CreateTenantButton } from './CreateTenantButton';
import { EmptyTenants } from './EmptyTenants';
import { TenantFilters } from './TenantFilters';

export const metadata: Metadata = { title: 'Cửa hàng' };

const dateFmt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const { status = '', search = '' } = await searchParams;
  const qs = new URLSearchParams();
  if (status in TENANT_STATUS) qs.set('status', status);
  if (search.trim()) qs.set('search', search.trim());
  const tenants = await backend<Tenant[]>(`/admin/tenants?${qs}`);
  const filtered = qs.size > 0;

  return (
    <div className="page">
      <PageHeader title="Cửa hàng" subtitle={`${tenants.length} cửa hàng${filtered ? ' (đang lọc)' : ''}`} actions={<CreateTenantButton />} />
      <TenantFilters status={status as TenantStatus | ''} search={search} />

      <TableWrap>
        {tenants.length === 0 ? (
          <EmptyTenants filtered={filtered} />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Cửa hàng</th>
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
    </div>
  );
}
