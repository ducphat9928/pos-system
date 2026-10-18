import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend, backendList } from '@/lib/backend';
import { paging } from '@/lib/paging';
import { isPlanFilter, monthTitle, vnMonthRange, vnMonthStart } from '@/lib/month';
import { INVOICE_SOURCE, INVOICE_STATUS, type Invoice, type InvoiceStatus, type Plan } from '@/lib/types';
import { Pagination } from '../Pagination';
import { ClickableRow } from '../tenants/ClickableRow';
import { StatusFilter } from './StatusFilter';

export const metadata: Metadata = { title: 'Hoá đơn' };

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; month?: string; plan?: string; page?: string }> }) {
  const { status = '', month = '', plan: planParam = '', page } = await searchParams;
  const plan = isPlanFilter(planParam) ? planParam : '';
  const qs = new URLSearchParams();
  if (status in INVOICE_STATUS) qs.set('status', status);
  // ?month=this (từ ô “Đã thu tháng này” ở Tổng quan): chỉ hoá đơn thanh toán xong trong tháng
  const thisMonth = month === 'this';
  if (thisMonth) qs.set('paidFrom', new Date(vnMonthStart()).toISOString());
  // ?month=YYYY-MM&plan=<id|none> (bấm cột biểu đồ “Tiền cước đã thu”): hoá đơn có khoản thu trong tháng đó, theo gói
  const range = vnMonthRange(month);
  if (range) {
    qs.set('paymentFrom', range.from.toISOString());
    qs.set('paymentTo', range.to.toISOString());
  }
  if (plan) qs.set('planId', plan);
  const pg = await paging(page);
  const [{ data: invoices, total }, open, plans] = await Promise.all([
    backendList<Invoice[]>(`/admin/invoices?${qs}&${pg.query}`),
    // Số liệu ở tiêu đề tính trên mọi hoá đơn chờ thu, không riêng trang đang xem
    backend<Invoice[]>('/admin/invoices?status=open&limit=500'),
    plan ? backend<Plan[]>('/admin/plans') : Promise.resolve([]),
  ]);
  const planLabel = plan === 'none' ? 'không có gói cước (bán máy, dịch vụ)' : plans.find((p) => p.id === plan)?.name;
  const chartFilter = range || plan ? [range && `có khoản thu trong ${monthTitle(month).toLowerCase()}`, planLabel && `gói ${planLabel}`].filter(Boolean).join(' · ') : null;
  const outstanding = open.reduce((s, i) => s + i.total - i.paidAmount, 0);

  return (
    <div className="page">
      <PageHeader
        title="Hoá đơn"
        subtitle={`${open.length} hoá đơn chờ thanh toán · còn phải thu ${formatVnd(outstanding)}đ`}
        actions={<StatusFilter value={status as InvoiceStatus | ''} />}
      />
      {thisMonth && (
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13.5 }}>
          Chỉ hiện hoá đơn thanh toán xong trong tháng này (từ Tổng quan) · <Link href="/admin/invoices">Bỏ lọc</Link>
        </p>
      )}
      {chartFilter && (
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13.5 }}>
          Chỉ hiện hoá đơn {chartFilter} (từ Tổng quan) · <Link href="/admin/invoices">Bỏ lọc</Link>
        </p>
      )}
      <TableWrap>
        {invoices.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            {chartFilter ? 'Không có hoá đơn nào khớp bộ lọc.' : thisMonth ? 'Tháng này chưa có hoá đơn nào thanh toán xong.' : 'Chưa có hoá đơn. Tạo bằng nút “Đăng ký / đổi gói” trong trang cửa hàng.'}
          </p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mã hoá đơn</th>
                <th>Cửa hàng</th>
                <th className="num">Tổng</th>
                <th className="num">Đã thu</th>
                <th>Hạn</th>
                <th>Nguồn</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => {
                const overdue = i.status === 'open' && Date.parse(i.dueDate) < Date.now();
                return (
                  <ClickableRow key={i.id} href={`/admin/invoices/${i.id}`}>
                    <td>
                      <Link href={`/admin/invoices/${i.id}`} className="row-link mono" style={{ fontWeight: 600 }}>
                        {i.code}
                      </Link>
                    </td>
                    <td>
                      {i.tenantName}
                      <div className="cell-sub mono">{i.tenantCode}</div>
                    </td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(i.total)}
                    </td>
                    <td className="num">{formatVnd(i.paidAmount)}</td>
                    <td className={overdue ? 'text-danger nowrap' : 'nowrap'}>{date.format(new Date(i.dueDate))}</td>
                    <td className="muted">{INVOICE_SOURCE[i.source]}</td>
                    <td>
                      <Badge tone={overdue ? 'danger' : INVOICE_STATUS[i.status].tone}>{overdue ? 'Quá hạn' : INVOICE_STATUS[i.status].label}</Badge>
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
