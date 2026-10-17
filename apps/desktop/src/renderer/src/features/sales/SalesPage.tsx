import { useCallback, useEffect, useRef, useState } from 'react';
import { ReceiptText, Trash2 } from 'lucide-react';
import type { Customer, Product, ProductSerial } from '@pos/shared-types';
import type { CheckoutResult, OrderDetail, SalesSummary, Voucher } from '@shared/ipc';
import { useHotkeys } from '@pos/ui';
import { hasBankAccount, useShopSettings } from '../../hooks/useShopSettings';
import { todayRange } from '../../lib/dates';
import { formatVnd } from '@pos/ui';
import { Alert, Button, PageHeader, Row, Stat, useToast } from '@pos/ui';
import { CartTable } from './CartTable';
import { CheckoutSuccessModal } from './CheckoutSuccessModal';
import { CustomerPicker } from './CustomerPicker';
import { LockedModal } from '../license/LockedModal';
import { usePrinter } from '../printing/usePrinter';
import { VietQrPaymentModal } from '../vietqr/VietQrPaymentModal';
import { PaymentPanel, type PayMethod } from './PaymentPanel';
import { ProductSearch } from './ProductSearch';
import { QuickPick } from './QuickPick';
import { SerialPickerModal } from './SerialPickerModal';
import { lineName, lineTotal, useCart, type CartLine } from './useCart';
import { OptionPickerModal } from './OptionPickerModal';
import { NoteModal } from './NoteModal';
import { useOptionGroups } from './useOptionGroups';
import { useLoyalty } from './useLoyalty';
import { displayCart, displayPaid } from '../../lib/display';
import './sales.css';

interface Props {
  active: boolean;
  /** Số đơn đang chờ chuyển khoản (mọi ngày). */
  pendingCount: number;
  onOrdersChanged: () => void;
  onOpenPendingOrders: () => void;
  onOpenSettings: () => void;
}

export function SalesPage({ active, pendingCount, onOrdersChanged, onOpenPendingOrders, onOpenSettings }: Props) {
  const toast = useToast();
  const cart = useCart();
  const { settings } = useShopSettings();
  const [method, setMethod] = useState<PayMethod>('cash');
  const [pendingQr, setPendingQr] = useState<OrderDetail | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [received, setReceived] = useState(0);
  const [receivedError, setReceivedError] = useState<string | null>(null);
  const [pickSerialFor, setPickSerialFor] = useState<Product | null>(null);
  /** Món có tuỳ chọn (size, topping…) đang chọn — thêm mới, hoặc sửa dòng `line`. */
  const [pickOptions, setPickOptions] = useState<{ product: Product; serial: ProductSerial | null; line?: CartLine } | null>(null);
  const [noteFor, setNoteFor] = useState<CartLine | null>(null);
  const groupsFor = useOptionGroups(active);
  const [done, setDone] = useState<CheckoutResult | null>(null);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [paying, setPaying] = useState(false);
  /** Bắt đầu đơn mới khi gói đang khoá → lý do từ main. */
  const [locked, setLocked] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);
  const { printing, printOrder } = usePrinter();

  /** Hiện màn thành công; tự in nếu đã bật trong Cài đặt. */
  const finish = async (result: CheckoutResult) => {
    setDone(result);
    const cash = result.payments.find((p) => p.method === 'cash' && p.status === 'confirmed');
    if (cash) displayPaid(settings?.shopName ?? '', result.order.total, 'cash', result.change);
    void loadSummary();
    const printer = await window.pos.printer.getSettings();
    if (printer.autoPrint) void printDone(result);
  };

  const printDone = (result: CheckoutResult) => {
    const isCash = result.payments.some((p) => p.method === 'cash');
    return printOrder(result.order.id, isCash ? { cash: { received: result.order.total + result.change, change: result.change } } : undefined);
  };

  // Khách thân thiết: ưu đãi hạng + đổi điểm (loyalty.discount = giảm tay + ưu đãi hạng)
  const loyalty = useLoyalty(customer, cart.subtotal, orderDiscount, voucher);

  /** Kiểm mã với máy (hạn, lượt, đúng khách) rồi áp; lỗi ném ra cho ô nhập mã hiện. */
  const applyVoucher = async (code: string) => setVoucher(await window.pos.vouchers.check(code, customer?.id ?? null, cart.subtotal));

  // Đổi khách: voucher tặng riêng khách khác thì gỡ
  useEffect(() => {
    if (voucher?.customerId && voucher.customerId !== customer?.id) {
      setVoucher(null);
      toast.show({ tone: 'info', title: `Đã bỏ voucher ${voucher.code}`, description: 'Mã này chỉ dành cho khách khác' });
    }
  }, [customer, voucher, toast]);
  const total = loyalty.total;
  const discount = cart.subtotal - total;

  const focusSearch = () => setTimeout(() => searchRef.current?.focus(), 0);

  const loadSummary = useCallback(async () => {
    const { from, to } = todayRange();
    setSummary(await window.pos.orders.summary(from, to));
  }, []);

  // Tải lại khi quay về trang (giá/tồn có thể đã đổi ở trang Sản phẩm).
  useEffect(() => {
    if (!active) return;
    void loadSummary();
    focusSearch();
  }, [active, loadSummary]);

  // Màn hình khách / hộp QR: hiện giỏ hàng khi đang bán (không đè màn QR / cảm ơn)
  useEffect(() => {
    if (pendingQr || done) return;
    const t = setTimeout(
      () =>
        displayCart(
          settings?.shopName ?? '',
          cart.lines.map((l) => ({ name: lineName(l), qty: l.qty, total: lineTotal(l) })),
          discount,
          total,
        ),
      150,
    );
    return () => clearTimeout(t);
  }, [cart.lines, discount, total, pendingQr, done, settings?.shopName]);

  // Giỏ trống (xoá giỏ / bỏ hết món / thanh toán xong) → hết "đơn đang bán", cho phép cài bản cập nhật.
  useEffect(() => {
    if (cart.lines.length === 0) void window.pos.license.endSale();
  }, [cart.lines.length]);

  const onAdd = async (product: Product, serial?: ProductSerial) => {
    // Món đầu tiên của đơn → xin "suất bán". Đã vào đơn thì không bao giờ bị khoá giữa chừng.
    if (cart.lines.length === 0) {
      const res = await window.pos.license.beginSale();
      if (!res.ok) return setLocked(res.reason ?? 'Gói cước đã hết hạn');
    }
    if (product.trackingMode === 'serial' && !serial) return setPickSerialFor(product);
    addWithOptions(product, serial ?? null);
  };

  /** Món có nhóm tuỳ chọn → mở hộp chọn size / topping trước khi vào giỏ. */
  const addWithOptions = (product: Product, serial: ProductSerial | null) => {
    if (groupsFor(product).length > 0) return setPickOptions({ product, serial });
    cart.add(product, serial);
    focusSearch();
  };

  const resetOrder = () => {
    cart.clear();
    setCustomer(null);
    setOrderDiscount(0);
    setVoucher(null);
    setReceived(0);
    setReceivedError(null);
    setMethod('cash');
    setDone(null);
    setPendingQr(null);
    focusSearch();
  };

  const pay = async () => {
    if (cart.lines.length === 0 || paying) return;
    if (method === 'vietqr' && !hasBankAccount(settings)) return toast.error('Chưa cài tài khoản nhận chuyển khoản');
    // Bỏ trống "Khách đưa" = đưa đúng tiền; gõ ít hơn thì báo ngay dưới ô
    if (method === 'cash' && received && received < total) return setReceivedError(`Khách đưa còn thiếu ${formatVnd(total - received)} ₫`);
    setPaying(true);
    try {
      const res = await window.pos.orders.checkout({
        items: cart.toCheckoutItems(),
        customerId: customer?.id ?? null,
        discount: loyalty.discount,
        redeemPoints: loyalty.redeemPoints || undefined,
        voucherCode: loyalty.voucherCode,
        payment: method === 'cash' ? { method: 'cash', received: received || total } : { method: 'vietqr' },
      });
      if (method === 'vietqr') {
        setPendingQr(res);
        onOrdersChanged();
      } else {
        void finish(res);
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (method === 'cash' && /khách đưa|Khách đưa/.test(msg)) setReceivedError(msg);
      else toast.error('Không thanh toán được', msg);
    } finally {
      setPaying(false);
    }
  };

  useHotkeys(
    {
      F2: () => searchRef.current?.focus(),
      F4: () => customerRef.current?.focus(),
      F9: () => void pay(),
    },
    { enabled: active },
  );

  return (
    <div className="sales">
      <section className="sales__main">
        <PageHeader
          title="Bán hàng"
          actions={
            summary && (
              <Row gap={8}>
                <Stat label="Đơn hôm nay" value={summary.orderCount} />
                <Stat label="Doanh thu" value={`${formatVnd(summary.revenue)} ₫`} />
              </Row>
            )
          }
        />
        {pendingCount > 0 && !pendingQr && (
          <Alert tone="warning">
            <span className="row" style={{ gap: 12 }}>
              <span>
                Có <b>{pendingCount}</b> đơn đang chờ chuyển khoản — hàng vẫn đang được giữ.
              </span>
              <Button size="sm" icon={ReceiptText} onClick={onOpenPendingOrders}>
                Xem đơn chờ
              </Button>
            </span>
          </Alert>
        )}
        <ProductSearch
          ref={searchRef}
          serialIdsInCart={cart.serialIds}
          onAdd={onAdd}
          onError={(m) => toast.error(m)}
          onMemberScan={async (code) => {
            const c = await window.pos.customers.findByMemberCode(code);
            if (c) {
              setCustomer(c);
              toast.success(`Đã chọn khách ${c.name}`);
            }
            return !!c;
          }}
          onVoucherScan={async (code) => {
            try {
              await applyVoucher(code);
              toast.success(`Đã áp voucher ${code.toUpperCase()}`);
            } catch (e) {
              const msg = (e as Error).message;
              if (/^Không có mã/.test(msg)) return false;
              toast.error('Không áp được voucher', msg);
            }
            return true;
          }}
        />
        <QuickPick active={active} onAdd={(p) => void onAdd(p)} />
        <CartTable
          cart={cart}
          canEditOptions={(l) => groupsFor(l.product).length > 0}
          onEditOptions={(l) => setPickOptions({ product: l.product, serial: l.serial, line: l })}
          onEditNote={setNoteFor}
        />
      </section>

      <aside className="sales__side">
        <div className="side-section">
          <div className="side-section__head">
            <span className="side-section__label">Khách hàng</span>
          </div>
          <CustomerPicker ref={customerRef} customer={customer} onChange={setCustomer} member={loyalty.member} />
        </div>

        <div className="side-section side-section--grow">
          <div className="side-section__head">
            <span className="side-section__label">Thanh toán</span>
            {cart.lines.length > 0 && (
              <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={resetOrder}>
                Huỷ đơn
              </Button>
            )}
          </div>
          <PaymentPanel
            itemCount={cart.itemCount}
            subtotal={cart.subtotal}
            orderDiscount={orderDiscount}
            onOrderDiscountChange={setOrderDiscount}
            method={method}
            onMethodChange={(m) => {
              setMethod(m);
              setReceivedError(null);
            }}
            bankReady={hasBankAccount(settings)}
            onOpenSettings={onOpenSettings}
            received={received}
            onReceivedChange={(v) => {
              setReceived(v);
              setReceivedError(null);
            }}
            receivedError={receivedError}
            paying={paying}
            disabled={cart.lines.length === 0}
            onPay={() => void pay()}
            loyalty={loyalty.view}
            redeemPoints={loyalty.redeemInput}
            onRedeemPointsChange={loyalty.setRedeemPoints}
            voucher={loyalty.applied}
            onApplyVoucher={applyVoucher}
            onRemoveVoucher={() => setVoucher(null)}
          />
        </div>
      </aside>

      {locked && (
        <LockedModal
          reason={locked}
          onClose={() => {
            setLocked(null);
            focusSearch();
          }}
        />
      )}
      {pickSerialFor && (
        <SerialPickerModal
          product={pickSerialFor}
          excludeIds={cart.serialIds}
          onPick={(s) => {
            setPickSerialFor(null);
            addWithOptions(pickSerialFor, s);
          }}
          onClose={() => {
            setPickSerialFor(null);
            focusSearch();
          }}
        />
      )}
      {pickOptions && (
        <OptionPickerModal
          productName={pickOptions.product.name}
          basePrice={pickOptions.product.salePrice}
          groups={groupsFor(pickOptions.product)}
          current={pickOptions.line?.options}
          currentNote={pickOptions.line?.note}
          confirmLabel={pickOptions.line ? 'Lưu' : 'Thêm vào đơn'}
          onConfirm={(options, note) => {
            if (pickOptions.line) cart.setOptions(pickOptions.line.key, options, note);
            else cart.add(pickOptions.product, pickOptions.serial, options, note);
            setPickOptions(null);
            focusSearch();
          }}
          onClose={() => {
            setPickOptions(null);
            focusSearch();
          }}
        />
      )}

      {noteFor && (
        <NoteModal
          productName={noteFor.product.name}
          note={noteFor.note}
          hint="In trên hoá đơn"
          onClose={() => {
            setNoteFor(null);
            focusSearch();
          }}
          onSave={(note) => {
            cart.setNote(noteFor.key, note);
            setNoteFor(null);
            focusSearch();
          }}
        />
      )}

      {pendingQr && hasBankAccount(settings) && (
        <VietQrPaymentModal
          detail={pendingQr}
          settings={settings}
          onPaid={(detail) => {
            setPendingQr(null);
            void finish({ ...detail, change: 0 });
            onOrdersChanged();
          }}
          onCancelled={() => {
            // Giữ giỏ hàng để thu ngân có thể đổi sang tiền mặt.
            setPendingQr(null);
            onOrdersChanged();
            toast.show({ tone: 'info', title: `Đã huỷ đơn ${pendingQr.order.code}`, description: 'Giỏ hàng vẫn còn, có thể thanh toán cách khác.' });
            focusSearch();
          }}
          onError={(m) => toast.error('Lỗi', m)}
        />
      )}

      {done && <CheckoutSuccessModal result={done} printing={printing} onPrint={() => void printDone(done)} onNewOrder={resetOrder} />}
    </div>
  );
}
