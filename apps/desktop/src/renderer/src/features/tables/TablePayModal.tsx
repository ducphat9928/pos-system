import { useEffect, useState } from 'react';
import { optionsLabel, type Customer, type Product } from '@pos/shared-types';
import type { CheckoutResult, OrderDetail, OrderItemDetail, Voucher } from '@shared/ipc';
import { Alert, formatVnd, Modal, Stack, useToast } from '@pos/ui';
import { useShopWords } from '../../hooks/useLicense';
import { CustomerPicker } from '../sales/CustomerPicker';
import { ProductSearch } from '../sales/ProductSearch';
import { PaymentPanel, type PayMethod } from '../sales/PaymentPanel';
import { useLoyalty } from '../sales/useLoyalty';
import { displayPaid } from '../../lib/display';

interface Props {
  detail: OrderDetail;
  bankReady: boolean;
  onOpenSettings: () => void;
  onClose: () => void;
  onPaid: (result: CheckoutResult) => void;
  /** Thêm món / dịch vụ ngay lúc thanh toán (khách mua thêm) — dùng hàm thêm của màn bàn, `detail` cập nhật theo. */
  onAddItem?: (product: Product) => void;
  /** Bấm một dòng → sửa tuỳ chọn (thêm trân châu…) / ghi chú. */
  onEditItem?: (item: OrderItemDetail) => void;
}

const NO_SERIALS = new Set<string>();

/** Thanh toán đơn của bàn: dùng lại khung thanh toán của màn Bán hàng. */
export function TablePayModal({ detail, bankReady, onOpenSettings, onClose, onPaid, onAddItem, onEditItem }: Props) {
  const toast = useToast();
  const w = useShopWords();
  const [customer, setCustomer] = useState<Customer | null>(detail.customer);
  const [discount, setDiscount] = useState(0);
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [received, setReceived] = useState(0);
  const [receivedError, setReceivedError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [deposit, setDeposit] = useState<{ customerName: string; amount: number } | null>(null);
  useEffect(() => void window.pos.reservations.depositFor(detail.order.id).then(setDeposit), [detail.order.id]);
  const subtotal = detail.order.total;
  const loyalty = useLoyalty(customer, subtotal, discount, voucher);
  const total = loyalty.total;
  // Tiền cọc chỉ trừ khi trả tiền mặt (mã chuyển khoản luôn theo đủ tổng đơn)
  const cashDue = Math.max(0, total - (deposit?.amount ?? 0));

  const pay = async () => {
    if (paying) return;
    // Bỏ trống "Khách đưa" = đưa đúng tiền; gõ ít hơn thì báo ngay dưới ô
    if (method === 'cash' && received && received < cashDue) return setReceivedError(`Khách đưa còn thiếu ${formatVnd(cashDue - received)} ₫`);
    setPaying(true);
    try {
      const res = await window.pos.tables.pay({
        orderId: detail.order.id,
        customerId: customer?.id ?? null,
        discount: loyalty.discount,
        redeemPoints: loyalty.redeemPoints || undefined,
        voucherCode: loyalty.voucherCode,
        payment: method === 'cash' ? { method: 'cash', received: received || cashDue } : { method: 'vietqr' },
        applyDeposit: method === 'cash' && !!deposit,
      });
      // Tiền mặt xong → màn hình khách / hộp QR hiện cảm ơn (chuyển khoản: màn QR lo phần này)
      if (method === 'cash') displayPaid((await window.pos.settings.get()).shopName, res.order.total, 'cash', res.change);
      onPaid(res);
    } catch (e) {
      const msg = (e as Error).message;
      if (method === 'cash' && /khách đưa|Khách đưa/.test(msg)) setReceivedError(msg);
      else toast.error('Không thanh toán được', msg);
    } finally {
      setPaying(false);
    }
  };

  return (
    <Modal title={`Thanh toán · ${detail.tableName ?? detail.order.code}`} size="sm" dismissable={false} onClose={onClose} hotkeys={{ F9: () => void pay() }}>
      <Stack gap={16}>
        {onAddItem && (
          <div className="table-pay__add">
            <span className="ui-field__label">Thêm {w.item}</span>
            <ProductSearch compact serialIdsInCart={NO_SERIALS} onAdd={(p) => onAddItem(p)} onError={(m) => toast.error(m)} />
            <ul className="table-pay__items">
              {detail.items.map((i) => (
                <li key={i.id}>
                  <button type="button" className="table-pay__item" disabled={!onEditItem || !!i.timeSessionId} onClick={() => onEditItem?.(i)} title="Bấm để thêm tuỳ chọn / ghi chú">
                    <span>
                      {i.qty} × {i.productName}
                      {i.options.length > 0 && <span className="muted"> · {optionsLabel(i.options)}</span>}
                      {i.note && <span className="muted"> · {i.note}</span>}
                    </span>
                    <span className="muted">{formatVnd(i.lineTotal)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <CustomerPicker customer={customer} onChange={setCustomer} member={loyalty.member} />
        {deposit && method === 'vietqr' && (
          <Alert tone="warning">
            {deposit.customerName} đã đặt cọc {formatVnd(deposit.amount)} ₫. Mã chuyển khoản theo đủ tổng đơn — chọn Tiền mặt để trừ cọc, hoặc hoàn cọc cho khách
            (ghi phiếu chi ở Thu chi).
          </Alert>
        )}
        <PaymentPanel
          itemCount={detail.items.reduce((n, i) => n + i.qty, 0)}
          subtotal={subtotal}
          orderDiscount={discount}
          onOrderDiscountChange={setDiscount}
          method={method}
          onMethodChange={(m) => {
            setMethod(m);
            setReceivedError(null);
          }}
          bankReady={bankReady}
          onOpenSettings={onOpenSettings}
          received={received}
          onReceivedChange={(v) => {
            setReceived(v);
            setReceivedError(null);
          }}
          receivedError={receivedError}
          paying={paying}
          disabled={detail.items.length === 0}
          onPay={() => void pay()}
          prepaid={deposit?.amount ?? 0}
          loyalty={loyalty.view}
          redeemPoints={loyalty.redeemInput}
          onRedeemPointsChange={loyalty.setRedeemPoints}
          voucher={loyalty.applied}
          onApplyVoucher={async (code) => setVoucher(await window.pos.vouchers.check(code, customer?.id ?? null, subtotal))}
          onRemoveVoucher={() => setVoucher(null)}
        />
      </Stack>
    </Modal>
  );
}
