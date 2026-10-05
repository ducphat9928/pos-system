'use client';

import { useState, useTransition } from 'react';
import { Link2 } from 'lucide-react';
import { Button, Row, Select, useToast } from '@pos/ui';
import { matchBankTransaction } from '../../actions';

interface Props {
  txnId: string;
  amount: number;
  invoices: { id: string; label: string; remaining: number }[];
}

/** Gán giao dịch vào hoá đơn đang mở (ưu tiên gợi ý hoá đơn có số tiền còn lại bằng số tiền chuyển) hoặc bỏ qua. */
export function MatchControl({ txnId, amount, invoices }: Props) {
  const toast = useToast();
  const suggested = invoices.find((i) => i.remaining === amount)?.id ?? '';
  const [invoiceId, setInvoiceId] = useState(suggested);
  const [pickError, setPickError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (target: { invoiceId: string } | { ignore: true }) =>
    start(async () => {
      const r = await matchBankTransaction(txnId, target);
      if (r.ok) toast.success(r.message ?? 'Đã xử lý');
      else toast.error('Không xử lý được', r.error);
    });

  return (
    <Row gap={6}>
      <div className={pickError ? 'ui-field--error' : undefined} style={{ flex: 1, minWidth: 0 }}>
        <Select
          value={invoiceId}
          onChange={(e) => {
            setInvoiceId(e.target.value);
            setPickError(null);
          }}
        >
          <option value="">— Chọn hoá đơn —</option>
          {invoices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
              {i.remaining === amount ? ' ✓ khớp số tiền' : ''}
            </option>
          ))}
        </Select>
        {pickError && <span className="ui-field__error">{pickError}</span>}
      </div>
      <Button
        size="sm"
        variant="primary"
        icon={Link2}
        loading={pending}
        onClick={() => (invoiceId ? run({ invoiceId }) : setPickError('Chọn hoá đơn để gán'))}
      >
        Gán
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run({ ignore: true })}>
        Bỏ qua
      </Button>
    </Row>
  );
}
