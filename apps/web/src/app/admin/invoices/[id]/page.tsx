import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Badge, Card, PageHeader, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend, BackendError } from '@/lib/backend';
import { INVOICE_SOURCE, INVOICE_STATUS, PAYMENT_METHOD, type InvoiceDetail } from '@/lib/types';
import { InvoiceActions } from './InvoiceActions';
import { InvoiceQr } from './InvoiceQr';

export const metadata: Metadata = { title: 'Hoá đơn' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let inv: InvoiceDetail;
  try {
    inv = await backend<InvoiceDetail>(`/admin/invoices/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const status = INVOICE_STATUS[inv.status];
  const remaining = inv.total - inv.paidAmount;

  return (
    <div className="page">
      <Link href="/admin/invoices" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        <ArrowLeft size={15} /> Danh sách hoá đơn
      </Link>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            <span className="mono">{inv.code}</span> <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        }
        subtitle={
          <>
            <Link href={`/admin/tenants/${inv.tenantId}`}>{inv.tenantName}</Link> · {INVOICE_SOURCE[inv.source]} · tạo {dateTime.format(new Date(inv.createdAt))} · hạn{' '}
            {dateTime.format(new Date(inv.dueDate))}
          </>
        }
      />

      <div className="detail-grid">
        <div className="stack" style={{ gap: 20 }}>
          <Card title="Nội dung" flush>
            <table className="ui-table">
              <tbody>
                {inv.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.description}</td>
                    <td className="num">{it.qty}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(it.amount)}đ
                    </td>
                  </tr>
                ))}
                {inv.discount > 0 && (
                  <tr>
                    <td colSpan={2}>
                      Giảm trừ
                      {inv.note && <div className="cell-sub">{inv.note}</div>}
                    </td>
                    <td className="num text-success">−{formatVnd(inv.discount)}đ</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={2} style={{ fontWeight: 700 }}>
                    Tổng cộng
                  </td>
                  <td className="num" style={{ fontWeight: 700, fontSize: 18 }}>
                    {formatVnd(inv.total)}đ
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>

          <Card title={`Đã thu · ${formatVnd(inv.paidAmount)}đ`} flush>
            {inv.payments.length === 0 ? (
              <p className="muted" style={{ padding: 20 }}>
                Chưa có khoản thu nào.
              </p>
            ) : (
              <TableWrap>
                <table className="ui-table ui-table--compact">
                  <tbody>
                    {inv.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="nowrap">{dateTime.format(new Date(p.receivedAt))}</td>
                        <td>
                          {PAYMENT_METHOD[p.method]}
                          <div className="cell-sub">
                            {p.bankTxnId ? `Mã GD ngân hàng ${p.bankTxnId}` : p.recordedBy ? `Ghi bởi ${p.recordedBy}` : ''}
                            {p.note && ` · ${p.note}`}
                          </div>
                        </td>
                        <td className="num" style={{ fontWeight: 600 }}>
                          {formatVnd(p.amount)}đ
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>

        <div className="stack" style={{ gap: 20 }}>
          {inv.status === 'open' && (
            <Card title="Thanh toán" description={`Còn phải thu ${formatVnd(remaining)}đ`}>
              {inv.payment ? (
                <InvoiceQr payment={inv.payment} />
              ) : (
                <p className="muted" style={{ fontSize: 13.5 }}>
                  Chưa cấu hình tài khoản nhận cước (BILLING_BANK_BIN / BILLING_ACCOUNT_NO trong apps/backend/.env) — chỉ ghi nhận tiền tay.
                </p>
              )}
            </Card>
          )}
          {inv.status === 'open' && <InvoiceActions invoiceId={inv.id} remaining={remaining} canVoid={inv.paidAmount === 0} />}
        </div>
      </div>
    </div>
  );
}
