import { useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { OrderDetail, ShopSettings } from '@shared/ipc';
import { findBank } from '@shared/banks';
import { formatVnd } from '../../lib/money';
import { Button, Modal } from '../../ui';
import { VietQrImage } from './VietQrImage';

interface Props {
  /** Đơn đang ở trạng thái chờ chuyển khoản. */
  detail: OrderDetail;
  settings: ShopSettings;
  onPaid: (detail: OrderDetail) => void;
  onCancelled: () => void;
  onError: (message: string) => void;
}

/**
 * Màn khách quét mã. Thu ngân kiểm tra app ngân hàng/biến động số dư rồi bấm "Đã nhận tiền".
 * (Khi có backend + webhook ngân hàng, đơn sẽ tự chuyển sang đã thanh toán.)
 */
export function VietQrPaymentModal({ detail, settings, onPaid, onCancelled, onError }: Props) {
  const { order } = detail;
  const bank = findBank(settings.bankBin);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const run = async (kind: 'confirm' | 'cancel') => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'confirm') onPaid(await window.pos.orders.confirmPayment(order.id));
      else {
        await window.pos.orders.cancel(order.id, 'Khách không chuyển khoản');
        onCancelled();
      }
    } catch (e) {
      onError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Thanh toán chuyển khoản"
      subtitle={`Đơn ${order.code}${detail.customer ? ` · ${detail.customer.name}` : ''}`}
      size="lg"
      closable={false}
      onClose={() => undefined}
      hotkeys={{ F9: () => void run('confirm') }}
      footer={
        <>
          {confirmCancel ? (
            <Button variant="danger" icon={XCircle} loading={busy === 'cancel'} onClick={() => void run('cancel')}>
              Xác nhận huỷ đơn
            </Button>
          ) : (
            <Button variant="danger-ghost" icon={XCircle} disabled={!!busy} onClick={() => setConfirmCancel(true)}>
              Huỷ đơn
            </Button>
          )}
          <span className="spacer" />
          <Button variant="success" size="lg" icon={CheckCircle2} shortcut="F9" loading={busy === 'confirm'} onClick={() => void run('confirm')}>
            Đã nhận tiền
          </Button>
        </>
      }
    >
      <div className="qr-pay">
        <VietQrImage bankBin={settings.bankBin} accountNo={settings.bankAccountNo} amount={order.total} description={order.code} size={300} />
        <div className="qr-pay__info">
          <div className="qr-pay__amount">
            <span>Số tiền</span>
            <strong>{formatVnd(order.total)} ₫</strong>
          </div>
          <div className="qr-pay__rows">
            <div className="qr-pay__row">
              <span>Nội dung chuyển khoản</span>
              <b className="qr-pay__code">{order.code}</b>
            </div>
            <div className="qr-pay__row">
              <span>Ngân hàng</span>
              <b>{bank ? `${bank.shortName} — ${bank.name}` : settings.bankBin}</b>
            </div>
            <div className="qr-pay__row">
              <span>Số tài khoản</span>
              <b className="mono">{settings.bankAccountNo}</b>
            </div>
            {settings.bankAccountName && (
              <div className="qr-pay__row">
                <span>Chủ tài khoản</span>
                <b>{settings.bankAccountName}</b>
              </div>
            )}
          </div>
          <div className="qr-pay__waiting">
            <Loader2 size={16} className="ui-spin" />
            Đang chờ khách chuyển khoản — kiểm tra biến động số dư rồi bấm “Đã nhận tiền”.
          </div>
        </div>
      </div>
    </Modal>
  );
}
