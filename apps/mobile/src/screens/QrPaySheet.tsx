import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { findBank } from '@pos/shared-types';
import { Button, formatVnd, useToast, VietQrImage } from '@pos/ui';
import type { OrderDetail, ShopSettings } from '@shared/ipc';
import { pos, posEvents } from '../api';
import { Sheet } from '../components/Sheet';

/**
 * Khách quét mã VietQR trên màn hình điện thoại. Shop bật webhook ngân hàng → tiền về tự xác nhận
 * (bank-feed của desktop chạy trong Worker); chưa bật → thu ngân xem biến động số dư rồi bấm "Đã nhận tiền".
 */
export function QrPaySheet({ detail, settings, onPaid, onCancelled }: { detail: OrderDetail; settings: ShopSettings; onPaid: (d: OrderDetail) => void; onCancelled: () => void }) {
  const toast = useToast();
  const { order } = detail;
  const bank = findBank(settings.bankBin);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [short, setShort] = useState<number | null>(order.paidAmount > 0 ? order.paidAmount : null);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    void pos.bank.poke();
    void pos.bank.status().then((s) => setAutoConfirm(s.configured === true));
    return posEvents.onBankEvent((e) => {
      if (e.order?.order.id !== order.id) return;
      if (e.result === 'confirmed') {
        navigator.vibrate?.([80, 60, 80]);
        onPaidRef.current(e.order);
      } else if (e.result === 'short') setShort(e.order.order.paidAmount);
    });
  }, [order.id]);

  async function run(kind: 'confirm' | 'cancel') {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'confirm') onPaid(await pos.orders.confirmPayment(order.id));
      else {
        await pos.orders.cancel(order.id, 'Khách không chuyển khoản');
        onCancelled();
      }
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <Sheet
      title={`Chuyển khoản · ${order.code}`}
      closable={false}
      onClose={() => undefined}
      footer={
        <>
          {confirmCancel ? (
            <Button variant="danger" block icon={XCircle} loading={busy === 'cancel'} onClick={() => void run('cancel')}>
              {short ? `Huỷ — hoàn ${formatVnd(short)} ₫` : 'Xác nhận huỷ'}
            </Button>
          ) : (
            <Button variant="danger-ghost" block icon={XCircle} disabled={!!busy} onClick={() => setConfirmCancel(true)}>
              Huỷ đơn
            </Button>
          )}
          <Button variant="success" block icon={CheckCircle2} loading={busy === 'confirm'} onClick={() => void run('confirm')}>
            Đã nhận tiền
          </Button>
        </>
      }
    >
      <div className="m-qr">
        <VietQrImage bankBin={settings.bankBin} accountNo={settings.bankAccountNo} amount={order.total - order.paidAmount} description={order.code} size={260} />
        <div className="m-qr__amount">{formatVnd(order.total)} ₫</div>
        <div className="m-muted m-small">
          {bank?.shortName ?? settings.bankBin} · <span className="mono">{settings.bankAccountNo}</span>
          {settings.bankAccountName ? ` · ${settings.bankAccountName}` : ''}
        </div>
        <div className="m-muted m-small">
          Nội dung: <b className="mono">{order.code}</b>
        </div>
        <div className={short !== null ? 'm-qr__wait m-qr__wait--short' : 'm-qr__wait'}>
          {short !== null ? (
            <>Khách đã chuyển {formatVnd(short)} ₫ — còn thiếu {formatVnd(order.total - short)} ₫.</>
          ) : (
            <>
              <Loader2 size={16} className="ui-spin" />
              {autoConfirm ? 'Đang chờ tiền về — sẽ tự xác nhận.' : 'Kiểm tra biến động số dư rồi bấm “Đã nhận tiền”.'}
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}
