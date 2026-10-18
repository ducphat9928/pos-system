import { useCallback, useEffect, useState } from 'react';
import { Printer, Undo2 } from 'lucide-react';
import { Badge, Button, formatVnd, Input, useToast } from '@pos/ui';
import type { OrderDetail, OrderListItem, ShopSettings } from '@shared/ipc';
import { formatDateTime, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAYMENT_METHOD_LABEL } from '../../../desktop/src/renderer/src/lib/format';
import { ReturnModal } from '../../../desktop/src/renderer/src/features/orders/ReturnModal';
import { pos } from '../api';
import { Sheet } from '../components/Sheet';
import { printReceipt } from '../print';
import { QrPaySheet } from './QrPaySheet';
import { useShopType } from '../../../desktop/src/renderer/src/hooks/useLicense';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Đơn hàng theo ngày (mọi máy của shop sau khi đồng bộ): xem chi tiết, in lại, xử lý đơn chờ chuyển khoản. */
export function OrdersScreen({ settings }: { settings: ShopSettings }) {
  const { itemLabel } = useShopType();
  const [date, setDate] = useState(todayStr);
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    const from = new Date(`${date}T00:00:00`);
    const to = new Date(from.getTime() + 86_400_000);
    void pos.orders.list({ from: from.toISOString(), to: to.toISOString() }).then(setOrders);
  }, [date]);

  useEffect(load, [load]);

  return (
    <div className="m-page">
      <div className="m-toolbar">
        <h2>Đơn hàng</h2>
        <Input type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      {orders === null ? (
        <p className="m-muted">Đang tải…</p>
      ) : orders.length === 0 ? (
        <div className="m-empty m-muted">Không có đơn nào trong ngày.</div>
      ) : (
        <div className="m-list">
          {orders.map((o) => (
            <button key={o.id} type="button" className="m-list__row" onClick={() => setOpen(o.id)}>
              <div className="m-list__main">
                <b className="mono">{o.code}</b>
                <span className="m-muted m-small">
                  {formatDateTime(o.createdAt)} · {o.itemCount} {itemLabel}{o.customerName ? ` · ${o.customerName}` : ''}
                </span>
              </div>
              <div className="m-list__side">
                <b>{formatVnd(o.total)}</b>
                <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
              </div>
            </button>
          ))}
        </div>
      )}
      {open && (
        <OrderSheet
          id={open}
          settings={settings}
          onClose={() => setOpen(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}

function OrderSheet({ id, settings, onClose, onChanged }: { id: string; settings: ShopSettings; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [paying, setPaying] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returnedCount, setReturnedCount] = useState(0);

  const reload = useCallback(() => {
    void pos.orders.get(id).then(setDetail);
    void pos.returns.list(id).then((r) => setReturnedCount(r.length));
  }, [id]);
  useEffect(reload, [reload]);

  if (!detail) return null;
  const { order, items, payments } = detail;

  if (returning) {
    return (
      <ReturnModal
        detail={detail}
        onClose={() => setReturning(false)}
        onDone={() => {
          setReturning(false);
          reload();
          onChanged();
        }}
      />
    );
  }

  if (paying) {
    return (
      <QrPaySheet
        detail={detail}
        settings={settings}
        onPaid={(d) => {
          setPaying(false);
          setDetail(d);
          onChanged();
        }}
        onCancelled={() => {
          toast.success('Đã huỷ đơn');
          onChanged();
          onClose();
        }}
      />
    );
  }

  return (
    <Sheet
      title={`Đơn ${order.code}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            block
            icon={Printer}
            disabled={order.status === 'cancelled'}
            onClick={() => void printReceipt(detail, settings, { reprint: true }).catch((e: Error) => toast.error(e.message))}
          >
            In lại
          </Button>
          {order.status === 'pending_payment' && (
            <Button block onClick={() => setPaying(true)}>
              Thu tiền chuyển khoản
            </Button>
          )}
          {order.status === 'paid' && (
            <Button variant="secondary" block icon={Undo2} onClick={() => setReturning(true)}>
              Trả hàng
            </Button>
          )}
        </>
      }
    >
      <div className="m-detail">
        <div className="m-pay-row">
          <span className="m-muted">Trạng thái</span>
          <Badge tone={ORDER_STATUS_TONE[order.status]}>{ORDER_STATUS_LABEL[order.status]}</Badge>
        </div>
        <div className="m-pay-row">
          <span className="m-muted">Thời gian</span>
          <span>{formatDateTime(order.createdAt)}</span>
        </div>
        {detail.staffName && (
          <div className="m-pay-row">
            <span className="m-muted">Thu ngân</span>
            <span>{detail.staffName}</span>
          </div>
        )}
        {detail.customer && (
          <div className="m-pay-row">
            <span className="m-muted">Khách</span>
            <span>
              {detail.customer.name} {detail.customer.phone ? `· ${detail.customer.phone}` : ''}
            </span>
          </div>
        )}
        <div className="m-cart">
          {items.map((i) => (
            <div key={i.id} className="m-cart__line">
              <div className="m-cart__info">
                <div className="m-cart__name">{i.productName}</div>
                <div className="m-muted m-small">
                  {i.qty} × {formatVnd(i.unitPrice)}
                  {i.serialNumber ? ` · S/N ${i.serialNumber}` : ''}
                </div>
              </div>
              <div className="m-cart__total">{formatVnd(i.lineTotal)}</div>
            </div>
          ))}
        </div>
        {order.discount > 0 && (
          <div className="m-pay-row">
            <span className="m-muted">Giảm giá đơn</span>
            <span>−{formatVnd(order.discount)}</span>
          </div>
        )}
        <div className="m-pay-row m-pay-row--total">
          <span>Tổng</span>
          <b>{formatVnd(order.total)} ₫</b>
        </div>
        {returnedCount > 0 && (
          <div className="m-pay-row">
            <span className="m-muted">Phiếu trả hàng</span>
            <Badge tone="warning">{returnedCount} phiếu</Badge>
          </div>
        )}
        {payments
          .filter((p) => p.status === 'confirmed')
          .map((p) => (
            <div key={p.id} className="m-pay-row">
              <span className="m-muted">{PAYMENT_METHOD_LABEL[p.method]}</span>
              <span>{formatVnd(p.amount)}</span>
            </div>
          ))}
      </div>
    </Sheet>
  );
}
