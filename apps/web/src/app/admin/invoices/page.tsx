import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, PageHeader, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend } from '@/lib/backend';
import { INVOICE_SOURCE, INVOICE_STATUS, type Invoice, type InvoiceStatus } from '@/lib/types';
import { ClickableRow } from '../tenants/ClickableRow';
import { StatusFilter } from './StatusFilter';

export const metadata: Metadata = { title: 'Hoá đơn cước' };

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = '' } = await searchParams;
  const qs = status in INVOICE_STATUS ? `?status=${status}` : '';
  const invoices = await backend<Invoice[]>(`/admin/invoices${qs}`);
  const open = invoices.filter((i) => i.status === 'open');
  const outstanding = open.reduce((s, i) => s + i.total - i.paidAmount, 0);

  return (
    <div className="page">
      <PageHeader
        title="Hoá đơn cước"
        subtitle={`${open.length} hoá đơn chờ thanh toán · còn phải thu ${formatVnd(outstanding)}đ`}
        actions={<StatusFilter value={status as InvoiceStatus | ''} />}
      />
      <TableWrap>
        {invoices.length === 0 ? (
          <p className="muted" style={{ padding: 32, textAlign: 'center' }}>
            Chưa có hoá đơn. Tạo bằng nút “Đăng ký / đổi gói” trong trang cửa hàng.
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
    </div>
  );
}
