import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Badge, Card, PageHeader, Stat, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend } from '@/lib/backend';
import { CYCLE_LABEL, TENANT_STATUS, type Overview, type OverviewTrendPoint, type TenantStatus } from '@/lib/types';
import { ClickableRow } from '../tenants/ClickableRow';
import { OTHER_COLOR, PLAN_COLORS, type ChartSeries } from './chart-colors';
import { BarList, MonthlyColumns } from './charts';
import { OverviewTabs, type OverviewTab } from './OverviewTabs';
import { PlanFilter } from './PlanFilter';
import { StorageCard, type StorageReport } from './StorageCard';

export const metadata: Metadata = { title: 'Tổng quan' };

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const DAY = 24 * 60 * 60 * 1000;

/** Thứ tự hiển thị số shop theo trạng thái. */
const STATUS_ORDER: TenantStatus[] = ['active', 'trial', 'overdue_grace', 'soft_locked', 'suspended', 'lead', 'archived', 'cancelled'];

function daysLeftLabel(periodEnd: string): { text: string; tone: 'danger' | 'warning' | 'neutral' } {
  const days = Math.ceil((Date.parse(periodEnd) - Date.now()) / DAY);
  if (days < 0) return { text: `Quá hạn ${-days} ngày`, tone: 'danger' };
  if (days === 0) return { text: 'Hết hạn hôm nay', tone: 'danger' };
  return { text: `Còn ${days} ngày`, tone: days <= 3 ? 'warning' : 'neutral' };
}

function changeHint(now: number, before: number): string {
  if (before === 0) return now > 0 ? 'Tháng trước: 0đ' : 'Chưa có khoản thu';
  const pct = Math.round(((now - before) / before) * 100);
  return `Tháng trước ${formatVnd(before)}đ (${pct >= 0 ? '+' : ''}${pct}%)`;
}

/** Gom các ô (tháng × gói) thành từng dãy theo gói; màu theo vị trí gói trong danh sách, phần không có gói tô xám. */
function toSeries(o: Overview, points: OverviewTrendPoint[], otherLabel: string): ChartSeries[] {
  const keys = [...o.plans.map((p) => p.id), null];
  return keys
    .map((id) => {
      const i = o.plans.findIndex((p) => p.id === id);
      return {
        key: id ?? 'other',
        label: id ? o.plans[i]!.name : otherLabel,
        color: id ? (PLAN_COLORS[i] ?? OTHER_COLOR) : OTHER_COLOR,
        values: o.trend.months.map((m) => points.find((x) => x.month === m && x.planId === id)?.value ?? 0),
      };
    })
    .filter((s) => s.values.some((v) => v > 0));
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ tab?: string; plan?: string }> }) {
  const { tab: tabParam, plan: planParam } = await searchParams;
  const [o, storage] = await Promise.all([
    backend<Overview>(planParam ? `/admin/overview?plan=${encodeURIComponent(planParam)}` : '/admin/overview'),
    // Dung lượng lỗi (vd quét bảng quá lâu) không được làm hỏng trang Tổng quan
    backend<StorageReport>('/admin/storage').catch(() => null),
  ]);
  const customers = (o.tenantsByStatus.active ?? 0) + (o.tenantsByStatus.overdue_grace ?? 0) + (o.tenantsByStatus.soft_locked ?? 0);
  const alerts = [
    o.alerts.failedMessages > 0 && { href: '/admin/notifications?status=failed', text: `${o.alerts.failedMessages} tin nhắn Zalo gửi lỗi trong 30 ngày` },
    o.alerts.repairOverdue > 0 && { href: '/admin/devices?status=repairing', text: `${o.alerts.repairOverdue} máy bảo hành quá 7 ngày chưa trả` },
    o.alerts.warrantySoon > 0 && { href: '/admin/devices', text: `${o.alerts.warrantySoon} máy hết bảo hành trong 30 ngày` },
    o.openInvoices.overdue > 0 && { href: '/admin/invoices?status=open', text: `${o.openInvoices.overdue} hoá đơn đã quá hạn thanh toán` },
    ...(storage?.warnings ?? []).map((text) => ({ href: '/admin/overview?tab=storage', text })),
  ].filter((a): a is { href: string; text: string } => !!a);
  // Chia phần dưới thành tab để trang không cuộn quá dài
  const tabs: { id: OverviewTab; label: string; count?: number }[] = [
    { id: 'expiring', label: 'Sắp hết hạn', count: o.expiring.length },
    ...(storage ? [{ id: 'storage' as const, label: 'Dung lượng' }] : []),
  ];
  const tab = tabs.find((t) => t.id === tabParam)?.id ?? 'expiring';
  const planName = o.plans.find((p) => p.code === o.plan)?.name;
  const totalTenants = Object.values(o.tenantsByStatus).reduce((s, n) => s + n, 0);
  const statusRows = STATUS_ORDER.filter((s) => o.tenantsByStatus[s]).map((s) => ({
    key: s,
    label: TENANT_STATUS[s].label,
    value: o.tenantsByStatus[s]!,
    display: o.tenantsByStatus[s]!.toLocaleString('vi-VN'),
    color: PLAN_COLORS[0]!,
    href: `/admin/tenants?status=${s}`,
  }));
  const mrrRows = o.plans
    .map((p, i) => ({ p, i, row: o.mrrByPlan.find((r) => r.planId === p.id) }))
    .filter((x) => x.row && x.row.mrr > 0)
    .map(({ p, i, row }) => ({ key: p.id, label: `${p.name} · ${row!.tenants} shop`, value: row!.mrr, display: `${formatVnd(row!.mrr)}đ`, color: PLAN_COLORS[i] ?? OTHER_COLOR }));

  return (
    <div className="page stack" style={{ gap: 20 }}>
      <PageHeader
        title="Tổng quan"
        subtitle={`${planName ? `Gói ${planName}: ` : ''}${customers} shop đang trả phí · ${o.tenantsByStatus.trial ?? 0} shop dùng thử`}
      />

      <PlanFilter plans={o.plans} value={o.plan} colors={o.plans.map((_, i) => PLAN_COLORS[i] ?? OTHER_COLOR)}>
        <div className="overview-grid">
          <Link href="/admin/tenants?view=paying" className="overview-stat-link">
            <Stat
              label="Doanh thu định kỳ (MRR)"
              value={`${formatVnd(o.mrr)}đ`}
              hint={o.mrrAtRisk > 0 ? `${formatVnd(o.mrrAtRisk)}đ từ shop đang quá hạn` : `${o.payingTenants} gói đã trả tiền`}
            />
          </Link>
          <Link href="/admin/invoices?status=paid&month=this" className="overview-stat-link">
            <Stat label="Đã thu tháng này" value={`${formatVnd(o.revenue.thisMonth)}đ`} hint={changeHint(o.revenue.thisMonth, o.revenue.lastMonth)} />
          </Link>
          <Link href="/admin/invoices?status=open" className="overview-stat-link">
            <Stat
              label="Hoá đơn chờ thu"
              value={`${formatVnd(o.openInvoices.amount)}đ`}
              hint={`${o.openInvoices.count} hoá đơn${o.openInvoices.overdue ? ` · ${o.openInvoices.overdue} quá hạn` : ''}`}
            />
          </Link>
          <Link href="/admin/tenants?view=new" className="overview-stat-link">
            <Stat label="Shop mới tháng này" value={o.revenue.newTenants.toLocaleString('vi-VN')} hint={`Tổng ${totalTenants} shop`} />
          </Link>
        </div>

        {alerts.length > 0 && (
          <Alert tone="warning">
            <ul className="overview-alerts">
              {alerts.map((a) => (
                <li key={a.href + a.text}>
                  <Link href={a.href}>{a.text}</Link>
                </li>
              ))}
            </ul>
          </Alert>
        )}

        <div className="overview-charts">
          <Card title="Tiền cước đã thu" description="12 tháng gần nhất, theo gói của hoá đơn">
            <MonthlyColumns
              months={o.trend.months}
              series={toSeries(o, o.trend.revenue, 'Bán máy, dịch vụ')}
              unit="vnd"
              empty="Chưa có khoản thu nào trong 12 tháng"
            />
          </Card>
          <Card title="Shop mới" description="Số shop tạo mới mỗi tháng, theo gói đang dùng">
            <MonthlyColumns
              months={o.trend.months}
              series={toSeries(o, o.trend.newTenants, 'Chưa đăng ký gói')}
              unit="shop"
              empty="Chưa có shop mới trong 12 tháng"
            />
          </Card>
          <Card title="Cửa hàng theo trạng thái" description={`Tổng ${totalTenants} shop — bấm để xem danh sách`} className={o.plan ? 'overview-charts__wide' : undefined}>
            <BarList rows={statusRows} empty="Chưa có cửa hàng nào." />
          </Card>
          {!o.plan && (
            <Card title="MRR theo gói" description="Doanh thu định kỳ quy về 1 tháng của các gói đã trả tiền">
              <BarList rows={mrrRows} empty="Chưa có gói nào đã trả tiền." />
            </Card>
          )}
        </div>

        <OverviewTabs value={tab} items={tabs} />

        {tab === 'expiring' && (
          <Card title={planName ? `Sắp hết hạn & vừa quá hạn · ${planName}` : 'Sắp hết hạn & vừa quá hạn'} description="Gói hết hạn trong 7 ngày tới hoặc đã quá hạn không quá 8 ngày — nên gọi nhắc gia hạn">
            <TableWrap>
              {o.expiring.length === 0 ? (
                <p className="muted" style={{ padding: 24, textAlign: 'center' }}>
                  Không có shop nào sắp hết hạn trong 7 ngày tới.
                </p>
              ) : (
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Cửa hàng</th>
                      <th>Gói</th>
                      <th>Hết hạn</th>
                      <th>Trạng thái</th>
                      <th>Hoá đơn gia hạn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.expiring.map((e) => {
                      const left = daysLeftLabel(e.periodEnd);
                      return (
                        <ClickableRow key={e.tenantId} href={`/admin/tenants/${e.tenantId}`}>
                          <td>
                            <Link href={`/admin/tenants/${e.tenantId}`} className="row-link" style={{ fontWeight: 600 }}>
                              {e.name}
                            </Link>
                            <div className="cell-sub mono">
                              {e.code}
                              {e.phone ? ` · ${e.phone}` : ''}
                            </div>
                          </td>
                          <td>
                            {e.planName}
                            <div className="cell-sub">
                              {e.subscriptionStatus === 'trial' ? 'Dùng thử' : `${CYCLE_LABEL[e.billingCycle]} · ${formatVnd(e.price)}đ`}
                            </div>
                          </td>
                          <td className="nowrap">
                            {date.format(new Date(e.periodEnd))}
                            <div className={left.tone === 'neutral' ? 'cell-sub' : `cell-sub text-${left.tone}`}>{left.text}</div>
                          </td>
                          <td>
                            <Badge tone={TENANT_STATUS[e.tenantStatus].tone}>{TENANT_STATUS[e.tenantStatus].label}</Badge>
                          </td>
                          <td>{e.hasOpenInvoice ? <Badge tone="primary">Đã tạo, chờ thu</Badge> : <span className="muted">Chưa có</span>}</td>
                        </ClickableRow>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </TableWrap>
          </Card>
        )}


        {tab === 'storage' && storage && <StorageCard s={storage} />}
      </PlanFilter>
    </div>
  );
}
