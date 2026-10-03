'use client';

import { findBank } from '@pos/shared-types';
import { formatVnd, Stack, VietQrImage } from '@pos/ui';
import type { InvoiceDetail } from '@/lib/types';

/** Mã VietQR gửi chủ shop quét — nội dung là mã hoá đơn để webhook tự gạch nợ. */
export function InvoiceQr({ payment }: { payment: NonNullable<InvoiceDetail['payment']> }) {
  const bank = findBank(payment.bankBin);
  return (
    <Stack gap={12} style={{ alignItems: 'center', textAlign: 'center' }}>
      <VietQrImage bankBin={payment.bankBin} accountNo={payment.accountNo} amount={payment.amount} description={payment.description} size={220} />
      <div>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{formatVnd(payment.amount)}đ</div>
        <div className="muted" style={{ fontSize: 13 }}>
          {bank?.shortName ?? payment.bankBin} · <span className="mono">{payment.accountNo}</span>
          {payment.accountName && ` · ${payment.accountName}`}
        </div>
        <div style={{ marginTop: 6 }}>
          Nội dung: <b className="mono">{payment.description}</b>
        </div>
      </div>
    </Stack>
  );
}
