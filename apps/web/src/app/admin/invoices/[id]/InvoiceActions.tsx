'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { Banknote, XCircle } from 'lucide-react';
import { Alert, Button, Card, Field, Input, MoneyInput, Select, Stack, useToast } from '@pos/ui';
import { recordInvoicePayment, voidInvoice } from '../../../actions';

export function InvoiceActions({ invoiceId, remaining, canVoid }: { invoiceId: string; remaining: number; canVoid: boolean }) {
  const toast = useToast();
  const [state, action, pending] = useActionState(recordInvoicePayment.bind(null, invoiceId), null);
  const [amount, setAmount] = useState(remaining);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [voiding, startVoid] = useTransition();

  useEffect(() => {
    if (state?.ok) toast.success(state.message ?? 'Đã ghi nhận');
  }, [state, toast]);

  useEffect(() => setAmount(remaining), [remaining]);

  const error = state && !state.ok ? state : null;

  return (
    <Card title="Ghi nhận thu tiền" description="Khi khách trả tiền mặt hoặc chuyển khoản không qua webhook">
      <form noValidate
        action={action}
        onSubmit={(e) => {
          // Kiểm trước khi gửi (backend: số tiền ≥ 1đ) — báo dưới ô thay vì khoá nút
          if (amount > 0) return setAmountError(null);
          e.preventDefault();
          setAmountError('Nhập số tiền đã thu');
        }}
      >
        <Stack gap={14}>
          {error && <Alert>{error.error}</Alert>}
          <Field label="Hình thức" required error={error?.fields?.['method']}>
            <Select name="method" defaultValue="cash">
              <option value="cash">Tiền mặt</option>
              <option value="bank_manual">Chuyển khoản (ghi tay)</option>
            </Select>
          </Field>
          <Field label="Số tiền" required error={amountError ?? error?.fields?.['amount']} hint={amount < remaining ? 'Thu thiếu — hoá đơn vẫn mở' : undefined}>
            <MoneyInput
              value={amount}
              onChange={(v) => {
                setAmount(v);
                setAmountError(null);
              }}
            />
            <input type="hidden" name="amount" value={amount} />
          </Field>
          <Field label="Ghi chú" error={error?.fields?.['note']}>
            <Input name="note" placeholder="VD: thu khi lắp đặt" />
          </Field>
          <Button type="submit" variant="success" icon={Banknote} loading={pending}>
            Ghi nhận đã thu
          </Button>
          {canVoid &&
            (confirmVoid ? (
              <Button
                variant="danger"
                icon={XCircle}
                loading={voiding}
                onClick={() =>
                  startVoid(async () => {
                    const r = await voidInvoice(invoiceId);
                    if (r.ok) toast.success(r.message ?? 'Đã huỷ');
                    else toast.error('Không huỷ được', r.error);
                  })
                }
              >
                Xác nhận huỷ hoá đơn
              </Button>
            ) : (
              <Button variant="danger-ghost" icon={XCircle} onClick={() => setConfirmVoid(true)}>
                Huỷ hoá đơn
              </Button>
            ))}
        </Stack>
      </form>
    </Card>
  );
}
