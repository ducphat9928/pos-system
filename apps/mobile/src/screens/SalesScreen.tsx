import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, Minus, Plus, Printer, QrCode, ScanBarcode, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { groupsForProduct, optionsLabel, type Category, type Customer, type OptionGroup, type Product, type ProductSerial } from '@pos/shared-types';
import { Alert, Button, formatVnd, Input, Modal, MoneyInput, useDebouncedValue, useToast } from '@pos/ui';
import type { CheckoutResult, LicenseState, OrderDetail, ShopSettings } from '@shared/ipc';
import { CustomerPicker } from '../../../desktop/src/renderer/src/features/sales/CustomerPicker';
import { OptionPickerModal } from '../../../desktop/src/renderer/src/features/sales/OptionPickerModal';
import { lineTotal, useCart, type Cart, type CartLine } from '../../../desktop/src/renderer/src/features/sales/useCart';
import { pos } from '../api';
import { LicenseNotice, lockReason } from '../components/LicenseNotice';
import { Scanner } from '../components/Scanner';
import { Sheet } from '../components/Sheet';
import { Thumb } from '../components/Thumb';
import { printReceipt } from '../print';
import { QrPaySheet } from './QrPaySheet';
import { useShopType } from '../../../desktop/src/renderer/src/hooks/useLicense';

/** Gợi ý tiền khách đưa: đúng tiền, rồi làm tròn lên 50k / 100k / 500k (giống desktop). */
function cashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const ups = [50_000, 100_000, 200_000, 500_000].map((step) => Math.ceil(total / step) * step);
  return [...new Set([total, ...ups])].slice(0, 4);
}

const GRID_LIMIT = 60;

/**
 * Màn bán hàng mobile (bước M3): lưới chọn nhanh (sản phẩm ghim trước) + tìm / quét camera → giỏ → tiền mặt / VietQR.
 * Cùng hàm checkout của desktop chạy trong Worker — đơn, tồn kho, serial, lô FEFO giống hệt máy tính tiền.
 */
export function SalesScreen({
  settings,
  license,
  onLicense,
}: {
  settings: ShopSettings;
  license: Extract<LicenseState, { status: 'active' }>;
  onLicense: (s: LicenseState) => void;
}) {
  const shopType = useShopType();
  const canSell = license.canSell;
  const toast = useToast();
  const cart = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [text, setText] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [serialFor, setSerialFor] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [groups, setGroups] = useState<OptionGroup[]>([]);
  /** Món có nhóm tuỳ chọn (size, độ dài móng…) đang chờ chọn trước khi vào giỏ / dòng giỏ đang sửa tuỳ chọn. */
  const [pickOptions, setPickOptions] = useState<{ product: Product; serial: ProductSerial | null; line?: CartLine } | null>(null);
  /** '' = tất cả, '__none' = chưa phân loại. */
  const [categoryId, setCategoryId] = useState('');
  const query = useDebouncedValue(text.trim(), 150);

  const loadProducts = useCallback(() => {
    void pos.products.list().then((list) => {
      const sellable = list.filter((p) => p.isActive);
      sellable.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name, 'vi'));
      setProducts(sellable);
    });
    void pos.categories.list().then(setCategories);
    // Không tải được nhóm tuỳ chọn thì bán như món không có tuỳ chọn
    void pos.options.list().then(setGroups, () => undefined);
  }, []);
  const groupsFor = useCallback((p: Pick<Product, 'id' | 'categoryId'>) => groupsForProduct(groups, p), [groups]);

  /** Máy mới đăng nhập: lần đồng bộ đầu chưa xong (lastSyncAt null) → báo đang tải, xong là hiện sản phẩm ngay. */
  const [firstSync, setFirstSync] = useState(false);

  useEffect(() => {
    loadProducts();
    // Máy khác vừa thêm / sửa sản phẩm → đồng bộ kéo về; làm mới lưới định kỳ cho nhẹ
    const t = setInterval(loadProducts, 30_000);
    let waiting: number | undefined;
    // (lượt đầu chạy ngay sau đăng nhập; `enabled` chỉ có sau khi lượt đó bắt đầu nên không dựa vào nó)
    const giveUp = Date.now() + 60_000;
    void pos.sync.status().then((s) => {
      if (s.lastSyncAt) return;
      setFirstSync(true);
      waiting = window.setInterval(() => {
        void pos.sync.status().then((st) => {
          if (!st.lastSyncAt && !st.lastError && !st.blocked && Date.now() < giveUp) return;
          clearInterval(waiting);
          setFirstSync(false);
          loadProducts();
        });
      }, 2_000);
    });
    return () => {
      clearInterval(t);
      clearInterval(waiting);
    };
  }, [loadProducts]);

  useEffect(() => {
    if (!query) return setResults(null);
    let cancelled = false;
    void pos.products.list({ search: query }).then((r) => !cancelled && setResults(r.filter((p) => p.isActive).slice(0, 30)));
    return () => {
      cancelled = true;
    };
  }, [query]);

  const add = useCallback(
    async (product: Product, serial: ProductSerial | null = null) => {
      if (!canSell) return toast.error(lockReason(license));
      if (product.trackingMode === 'serial' && !serial) return setSerialFor(product);
      if (cart.lines.length === 0) {
        const r = await pos.license.beginSale();
        if (!r.ok) return toast.error(r.reason ?? 'Chưa được bán hàng');
      }
      navigator.vibrate?.(20);
      if (groupsFor(product).length > 0) return setPickOptions({ product, serial });
      cart.add(product, serial);
    },
    [canSell, cart, toast, license, groupsFor],
  );

  /** Mã quét / gõ: serial → mã vạch / SKU khớp chính xác → kết quả duy nhất (giống ô quét desktop). */
  const addByCode = useCallback(
    async (code: string) => {
      const q = code.trim();
      if (!q) return;
      const serial = await pos.stock.findSerial(q);
      if (serial) {
        if (serial.status !== 'in_stock') return toast.error(`Serial ${serial.serial} không còn trong kho`);
        if (cart.serialIds.has(serial.id)) return toast.error(`Serial ${serial.serial} đã có trong giỏ`);
        const p = await pos.products.get(serial.productId);
        if (p) return add(p, serial);
      }
      const list = await pos.products.list({ search: q });
      const pick = list.find((p) => p.barcode === q || p.sku === q.toUpperCase()) ?? (list.length === 1 ? list[0] : undefined);
      if (pick) {
        setText('');
        return add(pick);
      }
      if (list.length === 0) toast.error(`Không tìm thấy ${shopType.itemLabel} "${q}"`);
      else setText(q);
    },
    [add, cart.serialIds, toast],
  );

  const inCategory = useCallback(
    (p: Product) => categoryId === '' || (categoryId === '__none' ? p.categoryId === null : p.categoryId === categoryId),
    [categoryId],
  );
  const pool = useMemo(() => (results ?? products).filter(inCategory), [results, products, inCategory]);
  const shown = results ? pool : pool.slice(0, GRID_LIMIT);
  const qtyInCart = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of cart.lines) m.set(l.product.id, (m.get(l.product.id) ?? 0) + l.qty);
    return m;
  }, [cart.lines]);

  return (
    <div className="m-sales">
      <div className="m-sales__search">
        <Input
          icon={Search}
          placeholder={shopType.barcode ? 'Tìm tên, mã vạch, SKU…' : `Tìm tên ${shopType.itemLabel}…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void addByCode(text);
          }}
          right={
            text ? (
              <button type="button" className="m-icon-btn" onClick={() => setText('')} aria-label="Xoá">
                <X size={18} />
              </button>
            ) : undefined
          }
          enterKeyHint="search"
        />
        {/* Quét mã vạch bằng camera: chỉ loại hình bán hàng có mã vạch (quán / nail gõ tên hoặc bấm Chọn nhanh) */}
        {shopType.barcode && <Button variant="secondary" icon={ScanBarcode} onClick={() => setScanning(true)} aria-label="Quét mã" />}
      </div>

      <LicenseNotice license={license} onChange={onLicense} />

      {categories.length > 0 && (
        <div className="m-chips m-chips--scroll">
          {[{ id: '', name: 'Tất cả' }, ...categories, { id: '__none', name: 'Khác' }].map((c) => (
            <button key={c.id} type="button" className={categoryId === c.id ? 'm-chip m-chip--on' : 'm-chip'} onClick={() => setCategoryId(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="m-empty m-muted">{results || categoryId ? `Không có ${shopType.itemLabel} khớp` : firstSync ? 'Đang tải dữ liệu của shop lần đầu…' : `Chưa có ${shopType.itemLabel} — thêm ở tab ${shopType.catalogLabel} hoặc máy tính tiền.`}</div>
      ) : (
        <div className="m-grid">
          {shown.map((p) => {
            const inCart = qtyInCart.get(p.id) ?? 0;
            const out = !p.isService && p.trackingMode === 'quantity' && p.stockQty - inCart <= 0;
            return (
              <button key={p.id} type="button" className="m-tile" onClick={() => void add(p)}>
                {inCart > 0 && <span className="m-tile__badge">{inCart}</span>}
                <Thumb image={p.image} service={p.isService} size={56} />
                <span className="m-tile__name">{p.name}</span>
                <span className="m-tile__price">{formatVnd(p.salePrice)}</span>
                {!p.isService && <span className={out ? 'm-tile__stock m-tile__stock--out' : 'm-tile__stock'}>Tồn {p.stockQty}</span>}
              </button>
            );
          })}
        </div>
      )}
      {!results && pool.length > GRID_LIMIT && <p className="m-muted m-small m-center-text">Còn {pool.length - GRID_LIMIT} sản phẩm — tìm hoặc quét mã để thêm.</p>}

      {cart.lines.length > 0 && (
        <button type="button" className="m-cartbar" onClick={() => setCartOpen(true)}>
          <ShoppingCart size={20} />
          <span>{cart.itemCount} món</span>
          <b>{formatVnd(cart.subtotal)} ₫</b>
          <span className="m-cartbar__go">Thanh toán ›</span>
        </button>
      )}

      {scanning && (
        <Scanner
          continuous
          onClose={() => setScanning(false)}
          onCode={(code) => {
            void addByCode(code);
          }}
        />
      )}
      {serialFor && (
        <SerialSheet
          product={serialFor}
          exclude={cart.serialIds}
          onClose={() => setSerialFor(null)}
          onPick={(s) => {
            const p = serialFor;
            setSerialFor(null);
            void add(p, s);
          }}
        />
      )}
      {cartOpen && (
        <CheckoutSheet
          cart={cart}
          settings={settings}
          canEditOptions={(l) => !l.serial && groupsFor(l.product).length > 0}
          onEditOptions={(l) => setPickOptions({ product: l.product, serial: null, line: l })}
          onClose={() => setCartOpen(false)}
          onDone={loadProducts}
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
          }}
          onClose={() => {
            // Huỷ món đầu tiên của đơn → trả "suất bán" như lúc đóng giỏ trống
            if (!pickOptions.line && cart.lines.length === 0) void pos.license.endSale();
            setPickOptions(null);
          }}
        />
      )}
    </div>
  );
}

function SerialSheet({ product, exclude, onPick, onClose }: { product: Product; exclude: Set<string>; onPick: (s: ProductSerial) => void; onClose: () => void }) {
  const [list, setList] = useState<ProductSerial[] | null>(null);
  useEffect(() => {
    void pos.stock.listSerials(product.id, 'in_stock').then((r) => setList(r.filter((s) => !exclude.has(s.id))));
  }, [product.id, exclude]);
  return (
    <Sheet title={`Chọn serial — ${product.name}`} onClose={onClose}>
      {list === null ? (
        <p className="m-muted">Đang tải…</p>
      ) : list.length === 0 ? (
        <Alert tone="warning">Hết hàng — không còn serial nào trong kho.</Alert>
      ) : (
        <div className="m-list">
          {list.map((s) => (
            <button key={s.id} type="button" className="m-list__row" onClick={() => onPick(s)}>
              <span className="mono">{s.serial}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

type Step = { kind: 'cart' } | { kind: 'qr'; detail: OrderDetail } | { kind: 'done'; result: CheckoutResult | OrderDetail; received?: number };

function CheckoutSheet({
  cart,
  settings,
  canEditOptions,
  onEditOptions,
  onClose,
  onDone,
}: {
  cart: Cart;
  settings: ShopSettings;
  canEditOptions: (l: CartLine) => boolean;
  onEditOptions: (l: CartLine) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: 'cart' });
  const [discount, setDiscount] = useState(0);
  const [received, setReceived] = useState(0);
  const [receivedError, setReceivedError] = useState<string | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [busy, setBusy] = useState<'cash' | 'vietqr' | null>(null);
  const [confirming, setConfirming] = useState<'cash' | 'vietqr' | null>(null);
  const bankReady = !!(settings.bankBin && settings.bankAccountNo);

  const orderDiscount = Math.min(discount, cart.subtotal);
  const total = cart.subtotal - orderDiscount;
  const paidWith = received || total;

  /** Bấm nút thanh toán: kiểm tra tiền khách đưa rồi mới hỏi xác nhận (tránh bấm nhầm tạo đơn). */
  function askPay(method: 'cash' | 'vietqr') {
    if (busy) return;
    // Báo ngay dưới ô "Khách đưa" thay vì toast
    if (method === 'cash' && paidWith < total) return setReceivedError(`Khách đưa còn thiếu ${formatVnd(total - paidWith)} ₫`);
    setReceivedError(null);
    setConfirming(method);
  }

  async function pay(method: 'cash' | 'vietqr') {
    if (busy) return;
    setConfirming(null);
    setBusy(method);
    try {
      const result = await pos.orders.checkout({
        items: cart.toCheckoutItems(),
        customerId: customer?.id ?? null,
        discount: orderDiscount,
        payment: method === 'cash' ? { method: 'cash', received: paidWith } : { method: 'vietqr' },
      });
      cart.clear();
      void pos.license.endSale();
      onDone();
      setStep(method === 'cash' ? { kind: 'done', result, received: paidWith } : { kind: 'qr', detail: result });
    } catch (err) {
      const msg = (err as Error).message;
      if (method === 'cash' && /khách đưa|Khách đưa/.test(msg)) setReceivedError(msg);
      else toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  function close() {
    if (cart.lines.length === 0 && step.kind === 'cart') void pos.license.endSale();
    onClose();
  }

  if (step.kind === 'qr') {
    return (
      <QrPaySheet
        detail={step.detail}
        settings={settings}
        onPaid={(d) => setStep({ kind: 'done', result: d })}
        onCancelled={() => {
          toast.success('Đã huỷ đơn, hàng đã trả về kho');
          onDone();
          onClose();
        }}
      />
    );
  }

  if (step.kind === 'done') {
    const { result } = step;
    const change = step.received !== undefined ? step.received - result.order.total : 0;
    return (
      <Sheet
        title="Thanh toán xong"
        onClose={onClose}
        footer={
          <>
            <Button
              variant="secondary"
              block
              icon={Printer}
              onClick={() =>
                void printReceipt(result, settings, step.received !== undefined ? { cash: { received: step.received, change } } : {}).catch((e: Error) => toast.error(e.message))
              }
            >
              In hoá đơn
            </Button>
            <Button block icon={Plus} onClick={onClose}>
              Đơn mới
            </Button>
          </>
        }
      >
        <div className="m-done">
          <div className="m-done__code">Đơn {result.order.code}</div>
          <div className="m-done__total">{formatVnd(result.order.total)} ₫</div>
          {change > 0 && (
            <div className="m-done__change">
              Tiền thừa trả khách: <b>{formatVnd(change)} ₫</b>
            </div>
          )}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      title={`Giỏ hàng · ${cart.itemCount} món`}
      onClose={close}
      footer={
        <div className="m-pay">
          <Button variant="success" size="lg" icon={Banknote} block loading={busy === 'cash'} disabled={!cart.lines.length || !!busy} onClick={() => askPay('cash')}>
            Tiền mặt
          </Button>
          <Button variant="primary" size="lg" icon={QrCode} block loading={busy === 'vietqr'} disabled={!cart.lines.length || !bankReady || !!busy} onClick={() => askPay('vietqr')}>
            Chuyển khoản
          </Button>
        </div>
      }
    >
      {cart.lines.length === 0 ? (
        <p className="m-muted">Giỏ hàng trống.</p>
      ) : (
        <div className="m-cart">
          {cart.lines.map((l) => (
            <div key={l.key} className="m-cart__line">
              <Thumb image={l.product.image} service={l.product.isService} size={40} />
              <div className="m-cart__info">
                <div className="m-cart__name">{l.product.name}</div>
                <div className="m-muted m-small">
                  {l.serial ? <span className="mono">S/N {l.serial.serial}</span> : `${formatVnd(l.unitPrice)} ₫`}
                </div>
                {canEditOptions(l) ? (
                  <button type="button" className="m-cart__options" onClick={() => onEditOptions(l)}>
                    {l.options.length > 0 ? `+ ${optionsLabel(l.options)}` : '+ Chọn tuỳ chọn'}
                    {l.note ? ` · ${l.note}` : ''}
                  </button>
                ) : (
                  (l.options.length > 0 || l.note) && (
                    <div className="m-muted m-small">
                      {[l.options.length ? `+ ${optionsLabel(l.options)}` : null, l.note].filter(Boolean).join(' · ')}
                    </div>
                  )
                )}
              </div>
              {l.serial ? (
                <button type="button" className="m-icon-btn" onClick={() => cart.remove(l.key)} aria-label="Bỏ">
                  <Trash2 size={18} />
                </button>
              ) : (
                <div className="m-stepper">
                  <button type="button" onClick={() => (l.qty <= 1 ? cart.remove(l.key) : cart.update(l.key, { qty: l.qty - 1 }))} aria-label="Bớt">
                    {l.qty <= 1 ? <Trash2 size={16} /> : <Minus size={16} />}
                  </button>
                  <span>{l.qty}</span>
                  <button type="button" onClick={() => cart.update(l.key, { qty: l.qty + 1 })} aria-label="Thêm">
                    <Plus size={16} />
                  </button>
                </div>
              )}
              <div className="m-cart__total">{formatVnd(lineTotal(l))}</div>
            </div>
          ))}
        </div>
      )}

      <div className="m-pay-rows">
        <div className="m-customer">
          <CustomerPicker customer={customer} onChange={setCustomer} />
        </div>
        <div className="m-pay-row">
          <span className="m-muted">Tạm tính</span>
          <span>{formatVnd(cart.subtotal)} ₫</span>
        </div>
        <div className="m-pay-row">
          <span className="m-muted">Giảm giá đơn</span>
          <div style={{ width: 140 }}>
            <MoneyInput value={discount} onChange={setDiscount} placeholder="0" inputMode="numeric" />
          </div>
        </div>
        <div className="m-pay-row m-pay-row--total">
          <span>Khách trả</span>
          <b>{formatVnd(total)} ₫</b>
        </div>
        <div className="m-pay-row">
          <span className="m-muted">Khách đưa (tiền mặt)</span>
          <div style={{ width: 140 }}>
            <MoneyInput
              value={received}
              onChange={(v) => {
                setReceived(v);
                setReceivedError(null);
              }}
              placeholder={formatVnd(total)}
              inputMode="numeric"
              invalid={!!receivedError}
            />
          </div>
        </div>
        {receivedError && (
          <span className="ui-field__error" style={{ textAlign: 'right' }}>
            {receivedError}
          </span>
        )}
        <div className="m-chips">
          {cashSuggestions(total).map((v) => (
            <button key={v} type="button" className={received === v ? 'm-chip m-chip--on' : 'm-chip'} onClick={() => {
                setReceived(v);
                setReceivedError(null);
              }}
            >
              {formatVnd(v)}
            </button>
          ))}
        </div>
        {paidWith > total && (
          <div className="m-pay-row">
            <span className="m-muted">Tiền thừa</span>
            <b>{formatVnd(paidWith - total)} ₫</b>
          </div>
        )}
        {!bankReady && <p className="m-muted m-small">Chuyển khoản cần tài khoản ngân hàng của shop — cài ở tab Thêm → Cửa hàng &amp; hoá đơn.</p>}
      </div>
      {confirming && (
        <Modal
          title="Xác nhận thanh toán"
          size="sm"
          onClose={() => setConfirming(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(null)}>
                Huỷ
              </Button>
              <Button
                variant={confirming === 'cash' ? 'success' : 'primary'}
                icon={confirming === 'cash' ? Banknote : QrCode}
                onClick={() => void pay(confirming)}
              >
                Xác nhận
              </Button>
            </>
          }
        >
          <div className="m-pay-rows">
            <div className="m-pay-row">
              <span className="m-muted">Hình thức</span>
              <b>{confirming === 'cash' ? 'Tiền mặt' : 'Chuyển khoản (VietQR)'}</b>
            </div>
            <div className="m-pay-row">
              <span className="m-muted">Khách hàng</span>
              <span>{customer?.name ?? 'Khách lẻ'}</span>
            </div>
            <div className="m-pay-row">
              <span className="m-muted">Số món</span>
              <span>{cart.itemCount}</span>
            </div>
            <div className="m-pay-row m-pay-row--total">
              <span>Khách trả</span>
              <b>{formatVnd(total)} ₫</b>
            </div>
            {confirming === 'cash' && (
              <>
                <div className="m-pay-row">
                  <span className="m-muted">Khách đưa</span>
                  <span>{formatVnd(paidWith)} ₫</span>
                </div>
                {paidWith > total && (
                  <div className="m-pay-row">
                    <span className="m-muted">Tiền thừa</span>
                    <b>{formatVnd(paidWith - total)} ₫</b>
                  </div>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </Sheet>
  );
}
