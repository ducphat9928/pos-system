import { useCallback, useEffect, useState } from 'react';
import { CupSoda, Printer, QrCode, XCircle, Undo2 } from 'lucide-react';
import { optionsLabel, ucFirst } from '@pos/shared-types';
import type { OrderDetail, OrderReturn } from '@shared/ipc';
import { ReturnModal } from './ReturnModal';
import { useShopType } from '../../hooks/useLicense';
import { hasBankAccount, useShopSettings } from '../../hooks/useShopSettings';
import { formatDateTime, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAYMENT_METHOD_LABEL, RETURN_STATUS_LABEL, RETURN_STATUS_TONE } from '../../lib/format';
import { formatVnd } from '@pos/ui';
import { Alert, Badge, Button, Modal, Stack, TableWrap, useToast } from '@pos/ui';
import { usePrinter } from '../printing/usePrinter';
import { useCupLabels } from '../printing/useCupLabels';
import { VietQrPaymentModal } from '../vietqr/VietQrPaymentModal';
import './orders.css';

interface Props {
  orderId: string;
  onClose: () => void;
  onChanged: () => void;
}

export function OrderDetailModal({ orderId, onClose, onChanged }: Props) {
  const toast = useToast();
  const { settings } = useShopSettings();
  const shopType = useShopType();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returns, setReturns] = useState<OrderReturn[]>([]);
  const { printing, printOrder } = usePrinter();
  const { cupLabelsEnabled, printingCups, printCups } = useCupLabels();

  const load = useCallback(async () => {
    setDetail(await window.pos.orders.get(orderId));
    setReturns(await window.pos.returns.list(orderId));
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!detail) return null;
  const { order, items, payments, customer, staffName, loyalty, voucher, returnStatus } = detail;
  const pending = order.status === 'pending_payment';
  const lineDiscount = items.reduce((s, i) => s + i.discount, 0);

  const cancel = async () => {
    setBusy(true);
    try {
      await window.pos.orders.cancel(order.id, 'Huỷ từ danh sách đơn');
      toast.show({ tone: 'info', title: `Đã huỷ đơn ${order.code}`, description: 'Hàng đã được trả về kho.' });
      onChanged();
      await load();
      setConfirmCancel(false);
    } catch (e) {
      toast.error('Không huỷ được đơn', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        title={
          <span className="row">
            Đơn <span className="mono">{order.code}</span>
            {returnStatus ? (
              <Badge tone={RETURN_STATUS_TONE[returnStatus]}>{RETURN_STATUS_LABEL[returnStatus]}</Badge>
            ) : (
              <Badge tone={ORDER_STATUS_TONE[order.status]}>{ORDER_STATUS_LABEL[order.status]}</Badge>
            )}
          </span>
        }
        subtitle={`${formatDateTime(order.createdAt)}${staffName ? ` · Thu ngân: ${staffName}` : ''}`}
        size="lg"
        onClose={onClose}
        footer={
          <>
            {pending &&
              (confirmCancel ? (
                <Button variant="danger" icon={XCircle} loading={busy} onClick={() => void cancel()}>
                  Xác nhận huỷ & trả hàng về kho
                </Button>
              ) : (
                <Button variant="danger-ghost" icon={XCircle} onClick={() => setConfirmCancel(true)}>
                  Huỷ đơn
                </Button>
              ))}
            {order.status === 'paid' && returnStatus !== 'full' && (
              <Button icon={Undo2} onClick={() => setReturning(true)}>
                Trả hàng
              </Button>
            )}
            <span className="spacer" />
            {cupLabelsEnabled && order.status !== 'cancelled' && (
              <Button icon={CupSoda} loading={printingCups} onClick={() => void printCups(order.id)}>
                In tem ly
              </Button>
            )}
            <Button icon={Printer} loading={printing} onClick={() => void printOrder(order.id, { reprint: true })}>
              In lại hoá đơn
            </Button>
            {pending && (
              <Button variant="primary" icon={QrCode} disabled={!hasBankAccount(settings)} onClick={() => setShowQr(true)}>
                Mở mã QR thanh toán
              </Button>
            )}
          </>
        }
      >
        <Stack gap={16}>
          {pending && (
            <Alert tone="warning">
              Đơn đang chờ chuyển khoản — hàng đang được giữ trong kho. Mở mã QR để khách quét lại, hoặc huỷ đơn để trả hàng về kho.
            </Alert>
          )}

          <div className="order-meta">
            <div>
              <span>Khách hàng</span>
              <b>{customer ? customer.name : 'Khách lẻ'}</b>
              {customer?.phone && <span className="mono">{customer.phone}</span>}
            </div>
            <div>
              <span>Thanh toán</span>
              {payments.length === 0 ? (
                <b>—</b>
              ) : (
                payments.map((p) => (
                  <b key={p.id}>
                    {PAYMENT_METHOD_LABEL[p.method]} · {formatVnd(p.amount)} ₫
                    {p.status === 'pending' && <span className="text-warning"> (chờ)</span>}
                    {p.status === 'failed' && <span className="text-danger"> (huỷ)</span>}
                  </b>
                ))
              )}
              {order.paidAt && <span>lúc {formatDateTime(order.paidAt)}</span>}
            </div>
            {order.note && (
              <div>
                <span>Ghi chú</span>
                <b>{order.note}</b>
              </div>
            )}
          </div>

          <TableWrap>
            <table className="ui-table ui-table--compact">
              <thead>
                <tr>
                  <th>{ucFirst(shopType.itemLabel)}</th>
                  <th className="num">SL</th>
                  <th className="num">Đơn giá</th>
                  <th className="num">Giảm</th>
                  <th className="num">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{i.productName}</div>
                      {i.options.length > 0 && <div className="cell-sub">+ {optionsLabel(i.options)}</div>}
                      {/* Serial / bảo hành: chỉ khi món có, hoặc loại hình bán hàng bảo hành (báo rõ "Không bảo hành") */}
                      {(i.serialNumber || i.warrantyMonths > 0 || shopType.warranty) && (
                        <div className="cell-sub">
                          {i.serialNumber && <span className="mono">S/N {i.serialNumber} · </span>}
                          {i.warrantyMonths > 0 ? `BH ${i.warrantyMonths} tháng` : 'Không bảo hành'}
                        </div>
                      )}
                    </td>
                    <td className="num">{i.qty}</td>
                    <td className="num">{formatVnd(i.unitPrice)}</td>
                    <td className="num muted">{i.discount ? formatVnd(i.discount) : '—'}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(i.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>

          <div className="order-totals">
            <div>
              <span title={lineDiscount > 0 ? `Đã giảm ${formatVnd(lineDiscount)} ₫ trên từng dòng` : undefined}>
                Tạm tính{lineDiscount > 0 && ` (đã giảm ${formatVnd(lineDiscount)} trên từng dòng)`}
              </span>
              <span>{formatVnd(order.subtotal)} ₫</span>
            </div>
            {order.discount > 0 && (
              <div>
                <span>
                  Giảm giá đơn
                  {[voucher && `voucher ${voucher.code} ${formatVnd(voucher.amount)} ₫`, loyalty?.redeemed && `đổi ${formatVnd(loyalty.redeemed)} điểm = ${formatVnd(loyalty.redeemAmount)} ₫`]
                    .filter(Boolean)
                    .map((t) => ` · ${t}`)
                    .join('')}
                </span>
                <span>−{formatVnd(order.discount)} ₫</span>
              </div>
            )}
            <div className="order-totals__grand">
              <span>Tổng cộng</span>
              <span>{formatVnd(order.total)} ₫</span>
            </div>
            {loyalty && loyalty.earned > 0 && (
              <div>
                <span>Điểm tích luỹ</span>
                <span className="text-success">+{formatVnd(loyalty.earned)} điểm</span>
              </div>
            )}
          </div>

          {returns.length > 0 && (
            <Alert tone="warning">
              <Stack gap={4}>
                <b>Đã trả hàng ({returns.length} phiếu · hoàn {formatVnd(returns.reduce((s, r) => s + r.refundAmount, 0))} ₫)</b>
                {returns.map((r) => (
                  <span key={r.id}>
                    <span className="mono">{r.code}</span> · {formatDateTime(r.createdAt)} · {r.items.map((i) => `${i.productName} × ${i.qty}`).join(', ')}
                    {r.refundAmount > 0 ? ` · hoàn ${formatVnd(r.refundAmount)} ₫ (${r.refundMethod === 'bank' ? 'chuyển khoản' : 'tiền mặt'})` : ' · không hoàn tiền'}
                    {!r.restock && ' · hàng lỗi, không nhập kho'}
                    {r.reason && ` · ${r.reason}`}
                  </span>
                ))}
              </Stack>
            </Alert>
          )}
        </Stack>
      </Modal>

      {returning && (
        <ReturnModal
          detail={detail}
          onClose={() => setReturning(false)}
          onDone={async () => {
            setReturning(false);
            onChanged();
            await load();
          }}
        />
      )}
      {showQr && hasBankAccount(settings) && (
        <VietQrPaymentModal
          detail={detail}
          settings={settings}
          onPaid={async () => {
            setShowQr(false);
            toast.success(`Đã nhận tiền đơn ${order.code}`);
            onChanged();
            await load();
          }}
          onCancelled={async () => {
            setShowQr(false);
            toast.show({ tone: 'info', title: `Đã huỷ đơn ${order.code}`, description: 'Hàng đã được trả về kho.' });
            onChanged();
            await load();
          }}
          onError={(m) => toast.error('Lỗi', m)}
        />
      )}
    </>
  );
}
