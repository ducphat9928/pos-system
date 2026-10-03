import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Customer, Product, ProductSerial } from '@pos/shared-types';
import type { CheckoutResult, SalesSummary } from '@shared/ipc';
import { CustomerBox } from '../components/CustomerBox';
import { MoneyInput } from '../components/MoneyInput';
import { SerialPicker } from '../components/SerialPicker';
import { todayRange } from '../lib/dates';
import { formatVnd } from '../lib/money';

interface CartLine {
  key: string;
  product: Product;
  serial: ProductSerial | null;
  qty: number;
  unitPrice: number;
  discount: number;
}

const lineTotal = (l: CartLine) => Math.max(0, l.qty * l.unitPrice - l.discount);

/** Các mệnh giá gợi ý khách đưa: đúng tiền, rồi làm tròn lên 50k / 100k / 500k / 1tr. */
function cashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const ups = [50_000, 100_000, 500_000, 1_000_000].map((step) => Math.ceil(total / step) * step);
  return [...new Set([total, ...ups])].slice(0, 4);
}

export function SalesPage({ active }: { active: boolean }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [received, setReceived] = useState(0);
  const [pickSerialFor, setPickSerialFor] = useState<Product | null>(null);
  const [done, setDone] = useState<CheckoutResult | null>(null);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);

  const subtotal = cart.reduce((s, l) => s + lineTotal(l), 0);
  const discount = Math.min(orderDiscount, subtotal);
  const total = subtotal - discount;
  const paidWith = received || total; // để trống = khách đưa đúng tiền
  const change = paidWith - total;
  const modalOpen = pickSerialFor !== null || done !== null;

  const serialIdsInCart = useMemo(
    () => new Set(cart.flatMap((l) => (l.serial ? [l.serial.id] : []))),
    [cart],
  );

  const loadSummary = useCallback(async () => {
    const { from, to } = todayRange();
    setSummary(await window.pos.orders.summary(from, to));
  }, []);

  // Tải lại khi quay về trang (giá/tồn có thể đã đổi ở trang Sản phẩm).
  useEffect(() => {
    if (!active) return;
    void loadSummary();
    searchRef.current?.focus();
  }, [active, loadSummary]);

  // Gợi ý sản phẩm khi gõ.
  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => void window.pos.products.list({ search: q }).then((r) => setResults(r.slice(0, 8))), 120);
    return () => clearTimeout(t);
  }, [search]);

  const focusSearch = () => setTimeout(() => searchRef.current?.focus(), 0);

  const addLine = (product: Product, serial: ProductSerial | null = null) => {
    setError(null);
    setCart((prev) => {
      if (!serial) {
        const existing = prev.find((l) => l.product.id === product.id && !l.serial);
        if (existing) return prev.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        { key: crypto.randomUUID(), product, serial, qty: 1, unitPrice: product.salePrice, discount: 0 },
      ];
    });
    setSearch('');
    setResults([]);
    setHighlight(-1);
    focusSearch();
  };

  const addProduct = (p: Product) => {
    if (p.trackingMode === 'serial') {
      setPickSerialFor(p);
      setSearch('');
      setResults([]);
    } else {
      addLine(p);
    }
  };

  /** Enter ở ô tìm: ưu tiên dòng đang chọn → serial → mã vạch/SKU khớp chính xác → kết quả duy nhất. */
  const onSearchEnter = async () => {
    if (highlight >= 0 && results[highlight]) return addProduct(results[highlight]);
    const text = search.trim();
    if (!text) return;

    const serial = await window.pos.stock.findSerial(text);
    if (serial) {
      if (serial.status !== 'in_stock') return setError(`Serial ${serial.serial} không còn trong kho`);
      if (serialIdsInCart.has(serial.id)) return setError(`Serial ${serial.serial} đã có trong giỏ`);
      const product = await window.pos.products.get(serial.productId);
      if (product) return addLine(product, serial);
    }

    const list = await window.pos.products.list({ search: text });
    const exact = list.find((p) => p.barcode === text || p.sku === text.toUpperCase());
    const pick = exact ?? (list.length === 1 ? list[0] : undefined);
    if (pick) return addProduct(pick);
    setResults(list.slice(0, 8));
    if (list.length === 0) setError(`Không tìm thấy "${text}"`);
  };

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const removeLine = (key: string) => setCart((prev) => prev.filter((l) => l.key !== key));

  const resetOrder = () => {
    setCart([]);
    setCustomer(null);
    setOrderDiscount(0);
    setReceived(0);
    setError(null);
    setDone(null);
    focusSearch();
  };

  const pay = async () => {
    if (cart.length === 0 || paying) return;
    setPaying(true);
    setError(null);
    try {
      const res = await window.pos.orders.checkout({
        items: cart.map((l) => ({
          productId: l.product.id,
          serialId: l.serial?.id ?? null,
          qty: l.qty,
          unitPrice: l.unitPrice,
          discount: l.discount,
        })),
        customerId: customer?.id ?? null,
        discount,
        payment: { method: 'cash', received: paidWith },
      });
      setDone(res);
      void loadSummary();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  // Phím tắt: F2 tìm hàng, F4 khách hàng, F9 thanh toán. Enter/Esc ở màn kết quả = đơn mới.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (done) {
        if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'F4') {
          e.preventDefault();
          resetOrder();
        }
        return;
      }
      if (modalOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerRef.current?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        void pay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="sales">
      <section className="sales-main">
        <header className="page-header">
          <h1>Bán hàng</h1>
          {summary && (
            <div className="subtle">
              Hôm nay: <b>{summary.orderCount}</b> đơn · <b>{formatVnd(summary.revenue)} ₫</b>
            </div>
          )}
        </header>

        <div className="search-box">
          <input
            ref={searchRef}
            autoFocus
            className="search-lg"
            placeholder="Quét mã vạch / serial, hoặc gõ tên sản phẩm… (F2)"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setHighlight(-1);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void onSearchEnter();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlight((h) => Math.min(h + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlight((h) => Math.max(h - 1, -1));
              } else if (e.key === 'Escape') {
                setSearch('');
              }
            }}
          />
          {results.length > 0 && (
            <ul className="dropdown">
              {results.map((p, i) => (
                <li
                  key={p.id}
                  className={i === highlight ? 'active' : ''}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    addProduct(p);
                  }}
                >
                  <span>
                    <span className="mono subtle">{p.sku}</span> {p.name}
                    {p.trackingMode === 'serial' && <span className="tag">Serial</span>}
                  </span>
                  <span>
                    <span className={p.stockQty > 0 ? 'subtle' : 'neg'}>tồn {p.stockQty}</span>
                    <b className="price">{formatVnd(p.salePrice)}</b>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <div className="alert">{error}</div>}

        <div className="table-wrap cart">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Sản phẩm</th>
                <th className="num">SL</th>
                <th className="num">Đơn giá</th>
                <th className="num">Giảm</th>
                <th className="num">Thành tiền</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cart.map((l, i) => {
                const overStock = !l.serial && l.qty > l.product.stockQty;
                return (
                  <tr key={l.key}>
                    <td className="subtle">{i + 1}</td>
                    <td className="cell-name">
                      {l.product.name}
                      <div className="subtle">
                        <span className="mono">{l.serial ? `S/N ${l.serial.serial}` : l.product.sku}</span>
                        {l.product.warrantyMonths > 0 && ` · BH ${l.product.warrantyMonths} tháng`}
                        {overStock && <span className="neg"> · chỉ còn {l.product.stockQty}</span>}
                      </div>
                    </td>
                    <td className="num cell-qty">
                      <input
                        type="number"
                        min={1}
                        disabled={!!l.serial}
                        value={l.qty}
                        className={overStock ? 'invalid' : ''}
                        onChange={(e) => updateLine(l.key, { qty: Math.max(1, Math.trunc(Number(e.target.value)) || 1) })}
                      />
                    </td>
                    <td className="cell-money">
                      <MoneyInput value={l.unitPrice} onChange={(v) => updateLine(l.key, { unitPrice: v })} />
                    </td>
                    <td className="cell-money">
                      <MoneyInput value={l.discount} onChange={(v) => updateLine(l.key, { discount: v })} />
                    </td>
                    <td className="num">
                      <b>{formatVnd(lineTotal(l))}</b>
                    </td>
                    <td className="row-actions">
                      <button className="small" onClick={() => removeLine(l.key)} title="Xoá dòng">
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
              {cart.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty">
                    Giỏ hàng trống — quét mã vạch hoặc tìm sản phẩm để thêm.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <aside className="sales-side">
        <div className="side-block">
          <div className="side-label">Khách hàng</div>
          <CustomerBox ref={customerRef} customer={customer} onChange={setCustomer} />
        </div>

        <div className="side-block totals">
          <div className="row">
            <span>Tạm tính ({cart.reduce((s, l) => s + l.qty, 0)} sp)</span>
            <span>{formatVnd(subtotal)}</span>
          </div>
          <div className="row">
            <span>Giảm giá đơn</span>
            <span className="w-160">
              <MoneyInput value={orderDiscount} onChange={setOrderDiscount} />
            </span>
          </div>
          <div className="row grand">
            <span>Khách cần trả</span>
            <span>{formatVnd(total)} ₫</span>
          </div>
        </div>

        <div className="side-block">
          <div className="row">
            <span>Khách đưa</span>
            <span className="w-160">
              <MoneyInput value={received} onChange={setReceived} />
            </span>
          </div>
          <div className="cash-buttons">
            {cashSuggestions(total).map((v) => (
              <button key={v} className={`small${received === v ? ' selected' : ''}`} onClick={() => setReceived(v)}>
                {formatVnd(v)}
              </button>
            ))}
          </div>
          <div className="row change">
            <span>Tiền thừa</span>
            <span className={change < 0 ? 'neg' : ''}>{formatVnd(change)} ₫</span>
          </div>
        </div>

        <button className="primary pay" disabled={cart.length === 0 || paying || change < 0} onClick={() => void pay()}>
          {paying ? 'Đang xử lý…' : 'Thanh toán tiền mặt (F9)'}
        </button>
        {cart.length > 0 && (
          <button className="danger-outline" onClick={resetOrder}>
            Huỷ đơn
          </button>
        )}
      </aside>

      {pickSerialFor && (
        <SerialPicker
          product={pickSerialFor}
          excludeIds={serialIdsInCart}
          onPick={(s) => {
            const p = pickSerialFor;
            setPickSerialFor(null);
            addLine(p, s);
          }}
          onClose={() => {
            setPickSerialFor(null);
            focusSearch();
          }}
        />
      )}

      {done && (
        <div className="modal-backdrop">
          <div className="modal narrow done">
            <div className="done-icon">✓</div>
            <h2>Thanh toán thành công</h2>
            <p className="mono big">{done.order.code}</p>
            <div className="totals">
              <div className="row">
                <span>Tổng tiền</span>
                <b>{formatVnd(done.order.total)} ₫</b>
              </div>
              <div className="row">
                <span>Khách đưa</span>
                <span>{formatVnd(done.order.total + done.change)} ₫</span>
              </div>
              <div className="row grand">
                <span>Tiền thừa</span>
                <span>{formatVnd(done.change)} ₫</span>
              </div>
            </div>
            {done.customer && <p className="subtle">Khách: {done.customer.name}</p>}
            <div className="actions">
              <button disabled title="Sẽ có ở bước in bill K80">
                In hoá đơn
              </button>
              <span className="spacer" />
              <button className="primary" autoFocus onClick={resetOrder}>
                Đơn mới (Enter)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
