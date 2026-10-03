import { CheckCircle2, Plus, Printer } from 'lucide-react';
import type { CheckoutResult } from '@shared/ipc';
import { formatVnd } from '../../lib/money';
import { Button, Modal } from '../../ui';

interface Props {
  result: CheckoutResult;
  printing: boolean;
  onPrint: () => void;
  onNewOrder: () => void;
}

export function CheckoutSuccessModal({ result, printing, onPrint, onNewOrder }: Props) {
  const { order, change, customer, payments } = result;
  const isTransfer = payments.some((p) => p.method === 'vietqr');
  return (
    <Modal
      title="Thanh toán thành công"
      hideHeader
      size="sm"
      onClose={onNewOrder}
      hotkeys={{ F8: onPrint }}
      footer={
        <>
          <Button icon={Printer} shortcut="F8" loading={printing} onClick={onPrint}>
            In hoá đơn
          </Button>
          <span className="spacer" />
          <Button variant="primary" icon={Plus} autoFocus onClick={onNewOrder} shortcut="Enter">
            Đơn mới
          </Button>
        </>
      }
    >
      <div className="success">
        <div className="success__icon">
          <CheckCircle2 size={36} />
        </div>
        <h2 className="success__title">{isTransfer ? 'Đã nhận chuyển khoản' : 'Thanh toán thành công'}</h2>
        <div className="success__code mono">{order.code}</div>
        {customer && <div className="muted">Khách: {customer.name}</div>}

        {isTransfer ? (
          <div className="success__change">
            <span>Đã nhận</span>
            <strong>{formatVnd(order.total)} ₫</strong>
          </div>
        ) : (
          <>
            <div className="success__rows">
              <div className="pay-row">
                <span className="muted">Tổng tiền</span>
                <b>{formatVnd(order.total)} ₫</b>
              </div>
              <div className="pay-row">
                <span className="muted">Khách đưa</span>
                <span>{formatVnd(order.total + change)} ₫</span>
              </div>
            </div>
            <div className="success__change">
              <span>Tiền thừa</span>
              <strong>{formatVnd(change)} ₫</strong>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
