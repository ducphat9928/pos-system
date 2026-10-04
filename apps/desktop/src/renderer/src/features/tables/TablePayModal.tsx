import { useState } from 'react';
import type { Customer } from '@pos/shared-types';
import type { CheckoutResult, OrderDetail } from '@shared/ipc';
import { Modal, Stack, useToast } from '@pos/ui';
import { CustomerPicker } from '../sales/CustomerPicker';
import { PaymentPanel, type PayMethod } from '../sales/PaymentPanel';
import { displayPaid } from '../../lib/display';

interface Props {
  detail: OrderDetail;
  bankReady: boolean;
  onOpenSettings: () => void;
  onClose: () => void;
  onPaid: (result: CheckoutResult) => void;
}

/** Thanh toán đơn của bàn: dùng lại khung thanh toán của màn Bán hàng. */
export function TablePayModal({ detail, bankReady, onOpenSettings, onClose, onPaid }: Props) {
  const toast = useToast();
  const [customer, setCustomer] = useState<Customer | null>(detail.customer);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [received, setReceived] = useState(0);
  const [paying, setPaying] = useState(false);
  const subtotal = detail.order.total;
  const total = subtotal - Math.min(discount, subtotal);

  const pay = async () => {
    if (paying) return;
    setPaying(true);
    try {
      const res = await window.pos.tables.pay({
        orderId: detail.order.id,
        customerId: customer?.id ?? null,
        discount: Math.min(discount, subtotal),
        payment: method === 'cash' ? { method: 'cash', received: received || total } : { method: 'vietqr' },
      });
      // Tiền mặt xong → màn hình khách / hộp QR hiện cảm ơn (chuyển khoản: màn QR lo phần này)
      if (method === 'cash') displayPaid((await window.pos.settings.get()).shopName, res.order.total, 'cash', res.change);
      onPaid(res);
    } catch (e) {
      toast.error('Không thanh toán được', (e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  return (
    <Modal title={`Thanh toán · ${detail.tableName ?? detail.order.code}`} size="sm" dismissable={false} onClose={onClose} hotkeys={{ F9: () => void pay() }}>
      <Stack gap={16}>
        <CustomerPicker customer={customer} onChange={setCustomer} />
        <PaymentPanel
          itemCount={detail.items.reduce((n, i) => n + i.qty, 0)}
          subtotal={subtotal}
          orderDiscount={discount}
          onOrderDiscountChange={setDiscount}
          method={method}
          onMethodChange={setMethod}
          bankReady={bankReady}
          onOpenSettings={onOpenSettings}
          received={received}
          onReceivedChange={setReceived}
          paying={paying}
          disabled={detail.items.length === 0}
          onPay={() => void pay()}
        />
      </Stack>
    </Modal>
  );
}
