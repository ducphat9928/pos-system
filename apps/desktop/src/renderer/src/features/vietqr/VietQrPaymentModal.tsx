import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { OrderDetail, ShopSettings } from '@shared/ipc';
import { findBank } from '@pos/shared-types';
import { formatVnd } from '@pos/ui';
import { Button, Modal, VietQrImage } from '@pos/ui';
import { displayIdle, displayPaid, displayQr } from '../../lib/display';
import './vietqr.css';

interface Props {
  /** Đơn đang ở trạng thái chờ chuyển khoản. */
  detail: OrderDetail;
  settings: ShopSettings;
  onPaid: (detail: OrderDetail) => void;
  onCancelled: () => void;
  onError: (message: string) => void;
}

/**
 * Màn khách quét mã. Shop đã bật webhook ngân hàng → tiền về là đơn tự chuyển sang đã thanh toán
 * (main xác nhận, modal tự đóng). Chưa bật → thu ngân kiểm tra biến động số dư rồi bấm "Đã nhận tiền".
 */
export function VietQrPaymentModal({ detail, settings, onPaid, onCancelled, onError }: Props) {
  const { order } = detail;
  const bank = findBank(settings.bankBin);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [autoConfirm, setAutoConfirm] = useState(false);
  /** Tổng khách đã chuyển (cộng dồn các lần) khi còn thiếu. */
  const [short, setShort] = useState<number | null>(order.paidAmount > 0 ? order.paidAmount : null);
  const onPaidRef = useRef(onPaid);
  // Đã nhận tiền (ngân hàng báo / thu ngân bấm) → màn hình khách hiện cảm ơn, hộp QR đọc "Đã nhận … đồng"
  onPaidRef.current = (d: OrderDetail) => {
    displayPaid(settings.shopName, d.order.total, 'vietqr');
    onPaid(d);
  };

  // Mở màn thu chuyển khoản → màn hình khách / hộp QR hiện mã QR đúng số tiền
  useEffect(() => {
    displayQr(detail, settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    void window.pos.bank.poke();
    void window.pos.bank.status().then((s) => setAutoConfirm(s.configured === true));
    return window.posEvents.onBankEvent((e) => {
      if (e.order?.order.id !== order.id) return;
      if (e.result === 'confirmed') onPaidRef.current(e.order);
      else if (e.result === 'short') setShort(e.order.order.paidAmount);
    });
  }, [order.id]);

  const run = async (kind: 'confirm' | 'cancel') => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'confirm') onPaidRef.current(await window.pos.orders.confirmPayment(order.id));
      else {
        await window.pos.orders.cancel(order.id, 'Khách không chuyển khoản');
        displayIdle(settings.shopName);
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
              {short ? `Huỷ đơn — nhớ hoàn ${formatVnd(short)} ₫ cho khách` : 'Xác nhận huỷ đơn'}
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
          {short !== null ? (
            <div className="qr-pay__waiting qr-pay__waiting--short">
              <XCircle size={16} />
              Khách đã chuyển {formatVnd(short)} ₫ — còn thiếu {formatVnd(order.total - short)} ₫. Chuyển bù đủ là đơn tự xác nhận.
            </div>
          ) : (
            <div className="qr-pay__waiting">
              <Loader2 size={16} className="ui-spin" />
              {autoConfirm
                ? 'Đang chờ khách chuyển khoản — tiền về máy sẽ tự xác nhận và đọc loa.'
                : 'Đang chờ khách chuyển khoản — kiểm tra biến động số dư rồi bấm “Đã nhận tiền”.'}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
