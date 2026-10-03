import type { Metadata } from 'next';
import { Alert, PageHeader, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend } from '@/lib/backend';
import type { BankTransaction, Invoice } from '@/lib/types';
import { MatchControl } from './MatchControl';

export const metadata: Metadata = { title: 'Đối soát' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export default async function ReconcilePage() {
  const [txns, open] = await Promise.all([backend<BankTransaction[]>('/admin/bank-transactions'), backend<Invoice[]>('/admin/invoices?status=open')]);

  return (
    <div className="page">
      <PageHeader title="Đối soát chuyển khoản" subtitle="Tiền đã về tài khoản nhưng không tự khớp được hoá đơn (ghi sai nội dung, sai số tiền, trả trùng…)" />
      {txns.length === 0 ? (
        <Alert tone="success">Không có giao dịch nào cần đối soát.</Alert>
      ) : (
        <TableWrap>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Nội dung chuyển khoản</th>
                <th>Tài khoản</th>
                <th className="num">Số tiền</th>
                <th style={{ width: 360 }}>Xử lý</th>
              </tr>
            </thead>
            <tbody>
              {txns.map((t) => (
                <tr key={t.id}>
                  <td className="nowrap">{dateTime.format(new Date(t.transactedAt))}</td>
                  <td>
                    <span className="mono">{t.description || '—'}</span>
                    <div className="cell-sub">
                      {t.provider} · mã GD {t.txnId}
                    </div>
                  </td>
                  <td className="mono">{t.accountNumber ?? '—'}</td>
                  <td className="num" style={{ fontWeight: 600 }}>
                    {formatVnd(t.amount)}đ
                  </td>
                  <td>
                    <MatchControl
                      txnId={t.id}
                      amount={t.amount}
                      invoices={open.map((i) => ({ id: i.id, label: `${i.code} · ${i.tenantName} · còn ${formatVnd(i.total - i.paidAmount)}đ`, remaining: i.total - i.paidAmount }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}
