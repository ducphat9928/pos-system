import { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Customer, Product, ProductSerial } from '@pos/shared-types';
import type { CheckoutResult, SalesSummary } from '@shared/ipc';
import { useHotkeys } from '../../hooks/useHotkeys';
import { todayRange } from '../../lib/dates';
import { formatVnd } from '../../lib/money';
import { Button, PageHeader, Row, Stat, useToast } from '../../ui';
import { CartTable } from './CartTable';
import { CheckoutSuccessModal } from './CheckoutSuccessModal';
import { CustomerPicker } from './CustomerPicker';
import { PaymentPanel } from './PaymentPanel';
import { ProductSearch } from './ProductSearch';
import { SerialPickerModal } from './SerialPickerModal';
import { useCart } from './useCart';
import './sales.css';

export function SalesPage({ active }: { active: boolean }) {
  const toast = useToast();
  const cart = useCart();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [received, setReceived] = useState(0);
  const [pickSerialFor, setPickSerialFor] = useState<Product | null>(null);
  const [done, setDone] = useState<CheckoutResult | null>(null);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [paying, setPaying] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);

  const discount = Math.min(orderDiscount, cart.subtotal);
  const total = cart.subtotal - discount;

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

  const onAdd = (product: Product, serial?: ProductSerial) => {
    if (product.trackingMode === 'serial' && !serial) return setPickSerialFor(product);
    cart.add(product, serial ?? null);
    focusSearch();
  };

  const resetOrder = () => {
    cart.clear();
    setCustomer(null);
    setOrderDiscount(0);
    setReceived(0);
    setDone(null);
    focusSearch();
  };

  const pay = async () => {
    if (cart.lines.length === 0 || paying) return;
    setPaying(true);
    try {
      const res = await window.pos.orders.checkout({
        items: cart.toCheckoutItems(),
        customerId: customer?.id ?? null,
        discount,
        payment: { method: 'cash', received: received || total },
      });
      setDone(res);
      void loadSummary();
    } catch (e) {
      toast.error('Không thanh toán được', (e as Error).message);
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
        <ProductSearch ref={searchRef} serialIdsInCart={cart.serialIds} onAdd={onAdd} onError={(m) => toast.error(m)} />
        <CartTable cart={cart} />
      </section>

      <aside className="sales__side">
        <div className="side-section">
          <div className="side-section__head">
            <span className="side-section__label">Khách hàng</span>
          </div>
          <CustomerPicker ref={customerRef} customer={customer} onChange={setCustomer} />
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
            received={received}
            onReceivedChange={setReceived}
            paying={paying}
            disabled={cart.lines.length === 0}
            onPay={() => void pay()}
          />
        </div>
      </aside>

      {pickSerialFor && (
        <SerialPickerModal
          product={pickSerialFor}
          excludeIds={cart.serialIds}
          onPick={(s) => {
            cart.add(pickSerialFor, s);
            setPickSerialFor(null);
            focusSearch();
          }}
          onClose={() => {
            setPickSerialFor(null);
            focusSearch();
          }}
        />
      )}

      {done && <CheckoutSuccessModal result={done} onNewOrder={resetOrder} />}
    </div>
  );
}
