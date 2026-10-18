import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, ChefHat, CupSoda, Minus, Pencil, Plus, Printer, ShoppingBag, StickyNote, Trash2, Wallet, XCircle } from 'lucide-react';
import { optionsLabel, optionsTotal, type OptionGroup, type OrderItemOption, type Product } from '@pos/shared-types';
import type { CheckoutResult, OrderDetail, OrderItemDetail, TableItemUpdate, TableView, TimerView } from '@shared/ipc';
import { Alert, Badge, Button, EmptyState, formatVnd, IconButton, Modal, useHotkeys, useToast } from '@pos/ui';
import { useFeature, useShopWords } from '../../hooks/useLicense';
import { hasBankAccount, useShopSettings } from '../../hooks/useShopSettings';
import { usePrinter } from '../printing/usePrinter';
import { useCupLabels } from '../printing/useCupLabels';
import { CheckoutSuccessModal } from '../sales/CheckoutSuccessModal';
import { ProductSearch } from '../sales/ProductSearch';
import { OptionPickerModal } from '../sales/OptionPickerModal';
import { QuickPick } from '../sales/QuickPick';
import { useOptionGroups } from '../sales/useOptionGroups';
import { VietQrPaymentModal } from '../vietqr/VietQrPaymentModal';
import { MoveTableModal } from './MoveTableModal';
import { NoteModal } from '../sales/NoteModal';
import { TablePayModal } from './TablePayModal';
import { TimerBar } from './TimerBar';
import { minutesSince } from './time';

const NO_SERIALS = new Set<string>();
const POLL_MS = 5_000;

interface Props {
  table: TableView;
  tables: TableView[];
  active: boolean;
  onBack: () => void;
  onMoved: (toTableId: string) => void;
  onOrdersChanged: () => void;
  onOpenSettings: () => void;
}

/** Gọi món / gửi bếp / thanh toán cho một bàn. */
export function TableOrderView({ table, tables, active, onBack, onMoved, onOrdersChanged, onOpenSettings }: Props) {
  const toast = useToast();
  const kitchen = useFeature('kitchenPrint');
  const w = useShopWords();
  // Gợi ý "In trên phiếu bếp" ở ô ghi chú chỉ khi máy in bếp của cửa hàng này bật in ghi chú (điện thoại không có máy in bếp).
  const [notesOnTicket, setNotesOnTicket] = useState(false);
  useEffect(() => {
    if (kitchen) void window.pos.tables.getKitchenPrinter?.().then((s) => setNotesOnTicket(s.enabled && s.printNotes));
  }, [kitchen]);
  const { settings } = useShopSettings();
  const { printing, printOrder } = usePrinter();
  const { cupLabelsEnabled, printingCups, printCups, reportAuto } = useCupLabels();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [timer, setTimer] = useState<TimerView | null>(null);
  const timeBilling = useFeature('timeBilling');
  const [busy, setBusy] = useState(false);
  const [noteFor, setNoteFor] = useState<OrderItemDetail | null>(null);
  const [removeSent, setRemoveSent] = useState<OrderItemDetail | null>(null);
  const [moving, setMoving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editOptions, setEditOptions] = useState<{ item: OrderItemDetail; groups: OptionGroup[] } | null>(null);
  const [pendingQr, setPendingQr] = useState<OrderDetail | null>(null);
  const [done, setDone] = useState<CheckoutResult | null>(null);
  const [pickOptionsFor, setPickOptionsFor] = useState<Product | null>(null);
  const groupsFor = useOptionGroups(active);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      Promise.all([window.pos.tables.order(table.id), window.pos.tables.timer(table.id)]).then(([d, t]) => {
        setDetail(d);
        setTimer(t);
      }),
    [table.id],
  );

  // Máy khác của quán có thể vừa gọi thêm món cho bàn này
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const run = async <T,>(fn: () => Promise<T>, errorTitle: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      toast.error(errorTitle, (e as Error).message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  /** Sửa chi tiết một dòng: món có nhóm tuỳ chọn → chọn lại tuỳ chọn + ghi chú; không có → chỉ ghi chú. */
  const editDetail = async (item: OrderItemDetail) => {
    const product = await window.pos.products.get(item.productId);
    const groups = product ? groupsFor(product) : [];
    if (groups.length) setEditOptions({ item, groups });
    else if (item.kitchenSentAt === null) setNoteFor(item);
    else toast.show({ tone: 'info', title: `${w.Item} đã gửi bếp — không sửa ghi chú được` });
  };

  const add = async (product: Product, options?: OrderItemOption[], note?: string | null) => {
    if (product.trackingMode === 'serial') return toast.error('Hàng quản lý theo serial', 'Bán ở màn Bán hàng.');
    // Món có size / topping… → chọn trước rồi mới gọi
    if (!options && groupsFor(product).length > 0) return setPickOptionsFor(product);
    const d = await run(() => window.pos.tables.addItems(table.id, [{ productId: product.id, qty: 1, options, note }]), `Không thêm được ${w.item}`);
    if (d) {
      setDetail(d);
      onOrdersChanged();
    }
    // Thêm từ cửa sổ Thanh toán: giữ con trỏ ở cửa sổ đó, không nhảy về ô tìm phía sau
    if (!paying) setTimeout(() => searchRef.current?.focus(), 0);
  };

  const update = async (item: OrderItemDetail, patch: TableItemUpdate) => {
    const d = await run(() => window.pos.tables.updateItem(item.id, patch), `Không sửa được ${w.item}`);
    if (d !== undefined) setDetail(d);
  };

  const sendKitchen = async () => {
    if (!detail) return;
    const r = await run(() => window.pos.tables.sendToKitchen(detail.order.id), 'Không in được phiếu bếp');
    if (!r) return;
    if (r.sent === 0) toast.show({ tone: 'info', title: 'Không có món mới cần gửi bếp' });
    else toast.success(r.printed ? `Đã gửi bếp ${r.sent} món` : `Đã đánh dấu gửi bếp ${r.sent} món`, r.printed ? undefined : 'Chưa bật máy in bếp ở Thiết bị quầy.');
    reportAuto(r.cupLabels);
    void load();
  };

  const timerAction = async (fn: () => Promise<TimerView>, errorTitle: string) => {
    const t = await run(fn, errorTitle);
    if (!t) return;
    setTimer(t);
    void load();
    onOrdersChanged();
  };

  /** Dừng giờ → tiền giờ thành một dòng đơn. Trả về đơn sau khi dừng (null = bàn trống lại). */
  const stopTimer = async (): Promise<OrderDetail | null | undefined> => {
    const d = await run(() => window.pos.tables.stopTimer(table.id), 'Không dừng được giờ');
    if (d === undefined) return undefined;
    setTimer(null);
    setDetail(d);
    onOrdersChanged();
    if (!d) {
      toast.show({ tone: 'info', title: 'Chưa đủ 1 phút — không tính tiền', description: `${table.name} trống lại.` });
      onBack();
    }
    return d;
  };

  /** Thanh toán: phòng đang tính giờ thì dừng giờ trước. */
  const startPay = async () => {
    if (timer) {
      const d = await stopTimer();
      if (!d) return;
    }
    setPaying(true);
  };

  const finish = async (result: CheckoutResult) => {
    setDone(result);
    onOrdersChanged();
    const printer = await window.pos.printer.getSettings();
    if (printer.autoPrint) void printDone(result);
  };

  const printDone = (result: CheckoutResult) => {
    const isCash = result.payments.some((p) => p.method === 'cash');
    return printOrder(result.order.id, isCash ? { cash: { received: result.order.total + result.change, change: result.change } } : undefined);
  };

  const order = detail?.order;
  const isDraft = order?.status === 'draft';
  const items = detail?.items ?? [];
  const unsent = items.filter((i) => i.kitchenSentAt === null && !i.timeSessionId).length;
  const showTimer = !!timer || (timeBilling && !!table.timeRateId);
  const modalOpen = !!(noteFor || removeSent || moving || cancelling || paying || pendingQr || done || pickOptionsFor);

  useHotkeys(
    {
      F2: () => searchRef.current?.focus(),
      F8: () => kitchen && isDraft && void sendKitchen(),
      F9: () => isDraft && (items.length > 0 || !!timer) && void startPay(),
      Escape: () => !modalOpen && onBack(),
    },
    { enabled: active && !modalOpen },
  );

  return (
    <div className="table-order">
      <section className="table-order__main">
        <div className="table-order__head">
          <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>
            Sơ đồ {w.seat}
          </Button>
          <div className="table-order__title-row">
            <h1 className="table-order__title">{table.name}</h1>
            {table.area && <span className="muted">{table.area}</span>}
            {order && (
              <span className="muted">
                · {order.code} · {minutesSince(order.createdAt)}
              </span>
            )}
          </div>
        </div>
        {order?.note && <div className="table-order__note">{order.note}</div>}
        {order?.status === 'pending_payment' && (
          <Alert tone="warning">
            {w.Seat} đang chờ chuyển khoản. Huỷ mã QR (ở màn Đơn hàng hoặc mở lại thanh toán) để thêm / sửa {w.item}.
          </Alert>
        )}
        {showTimer && (
          <TimerBar
            timer={timer}
            editable={order?.status !== 'pending_payment'}
            busy={busy}
            onStart={() => void timerAction(() => window.pos.tables.startTimer(table.id), 'Không bắt đầu được giờ')}
            onPause={() => void timerAction(() => window.pos.tables.pauseTimer(table.id), 'Không tạm dừng được')}
            onResume={() => void timerAction(() => window.pos.tables.resumeTimer(table.id), 'Không tiếp tục được')}
            onStop={() => void stopTimer()}
          />
        )}
        <ProductSearch ref={searchRef} serialIdsInCart={NO_SERIALS} onAdd={(p) => void add(p)} onError={(m) => toast.error(m)} />
        <QuickPick active={active} onAdd={(p) => void add(p)} />
      </section>

      <aside className="table-order__side">
        <div className="table-order__items">
          {items.length === 0 && !timer ? (
            <EmptyState icon={kitchen ? ChefHat : ShoppingBag} title={`Chưa có ${w.item}`} description={`Tìm ${w.item} ở ô bên trái hoặc bấm ô Chọn nhanh.`} />
          ) : (
            items.map((i) => {
              const sent = i.kitchenSentAt !== null;
              if (i.timeSessionId) {
                return (
                  <div key={i.id} className="order-line">
                    <div className="order-line__info">
                      <div className="order-line__name">{i.productName}</div>
                      {i.discount > 0 && <div className="order-line__sub">Giảm {formatVnd(i.discount)} ₫</div>}
                    </div>
                    <span className="order-line__count" />
                    <div className="order-line__total">{formatVnd(i.lineTotal)}</div>
                    {isDraft && (
                      <div className="order-line__actions">
                        <IconButton
                          size="sm"
                          variant="danger-ghost"
                          icon={Trash2}
                          label="Bỏ tiền giờ"
                          disabled={busy}
                          onClick={() => confirm('Bỏ dòng tiền giờ này? Khách sẽ không phải trả phần giờ này.') && void update(i, { qty: 0 })}
                        />
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <div key={i.id} className="order-line">
                  <div className="order-line__info">
                    <div className="order-line__name">{i.productName}</div>
                    {i.options.length > 0 && <div className="order-line__sub">+ {optionsLabel(i.options)}</div>}
                    {i.note && <div className="order-line__note">* {i.note}</div>}
                    <div className="order-line__sub">
                      {formatVnd(i.unitPrice)} ₫
                      {kitchen && (sent ? <Badge tone="success">Đã gửi bếp</Badge> : <Badge tone="warning">Chưa gửi</Badge>)}
                    </div>
                  </div>
                  {isDraft && (
                    <div className="order-line__qty">
                      <IconButton
                        size="sm"
                        variant="secondary"
                        icon={Minus}
                        label="Bớt"
                        disabled={busy}
                        onClick={() => (i.qty === 1 && sent ? setRemoveSent(i) : void update(i, { qty: i.qty - 1 }))}
                      />
                      <span className="order-line__count">{i.qty}</span>
                      <IconButton size="sm" variant="secondary" icon={Plus} label="Thêm" disabled={busy} onClick={() => void update(i, { qty: i.qty + 1 })} />
                    </div>
                  )}
                  {!isDraft && <span className="order-line__count">×{i.qty}</span>}
                  <div className="order-line__total">{formatVnd(i.lineTotal)}</div>
                  {isDraft && (
                    <div className="order-line__actions">
                      <IconButton size="sm" variant="ghost" icon={i.options.length || sent ? Pencil : StickyNote} label={`Chi tiết ${w.item} (tuỳ chọn, ghi chú)`} onClick={() => void editDetail(i)} />
                      <IconButton
                        size="sm"
                        variant="danger-ghost"
                        icon={Trash2}
                        label={`Bỏ ${w.item}`}
                        disabled={busy}
                        onClick={() => (sent ? setRemoveSent(i) : void update(i, { qty: 0 }))}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="table-order__foot">
          <div className="table-order__sum">
            <span>Tạm tính · {items.filter((i) => !i.timeSessionId).reduce((n, i) => n + i.qty, 0)} {w.item}</span>
            <b>{formatVnd((order?.total ?? 0) + (timer?.amount ?? 0))} ₫</b>
          </div>
          {timer && <div className="muted" style={{ fontSize: 12.5 }}>Gồm tiền giờ đang chạy {formatVnd(timer.amount)} ₫ — chốt khi dừng giờ / thanh toán</div>}
          {isDraft && (
            <>
              <div className="table-order__buttons">
                {kitchen && (
                  <Button icon={ChefHat} shortcut="F8" disabled={busy || unsent === 0} onClick={() => void sendKitchen()}>
                    Gửi bếp{unsent ? ` (${unsent})` : ''}
                  </Button>
                )}
                <Button icon={Printer} loading={printing} onClick={() => detail && void printOrder(detail.order.id)}>
                  In tạm tính
                </Button>
                {cupLabelsEnabled && (
                  <Button icon={CupSoda} loading={printingCups} disabled={!items.length} onClick={() => detail && void printCups(detail.order.id)}>
                    In tem ly
                  </Button>
                )}
                <Button icon={ArrowRightLeft} onClick={() => setMoving(true)}>
                  Gộp bill
                </Button>
                <Button variant="danger-ghost" icon={XCircle} onClick={() => setCancelling(true)}>
                  Huỷ {w.seat}
                </Button>
              </div>
              <Button variant="primary" size="lg" block icon={Wallet} shortcut="F9" disabled={items.length === 0 && !timer} loading={busy && !!timer} onClick={() => void startPay()}>
                {timer ? 'Dừng giờ & thanh toán' : 'Thanh toán'}
              </Button>
            </>
          )}
          {order?.status === 'pending_payment' && hasBankAccount(settings) && (
            <Button variant="primary" size="lg" block icon={Wallet} onClick={() => setPendingQr(detail)}>
              Mở lại mã chuyển khoản
            </Button>
          )}
        </div>
      </aside>

      {pickOptionsFor && (
        <OptionPickerModal
          productName={pickOptionsFor.name}
          basePrice={pickOptionsFor.salePrice}
          groups={groupsFor(pickOptionsFor)}
          confirmLabel={w.order}
          onConfirm={(options, note) => {
            setPickOptionsFor(null);
            void add(pickOptionsFor, options, note);
          }}
          onClose={() => {
            setPickOptionsFor(null);
            setTimeout(() => searchRef.current?.focus(), 0);
          }}
        />
      )}

      {noteFor && (
        <NoteModal
          productName={noteFor.productName}
          note={noteFor.note}
          hint={kitchen && notesOnTicket ? 'In trên phiếu bếp' : undefined}
          onClose={() => setNoteFor(null)}
          onSave={async (note) => {
            await update(noteFor, { note });
            setNoteFor(null);
          }}
        />
      )}

      {removeSent && (
        <Modal
          title="Bỏ món đã gửi bếp?"
          size="sm"
          onClose={() => setRemoveSent(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRemoveSent(null)}>
                Giữ lại
              </Button>
              <Button
                variant="danger"
                icon={Trash2}
                loading={busy}
                onClick={async () => {
                  await update(removeSent, { qty: removeSent.qty - 1 });
                  setRemoveSent(null);
                }}
              >
                Bỏ 1 món
              </Button>
              {removeSent.qty > 1 && (
                <Button
                  variant="danger"
                  loading={busy}
                  onClick={async () => {
                    await update(removeSent, { qty: 0 });
                    setRemoveSent(null);
                  }}
                >
                  Bỏ cả {removeSent.qty}
                </Button>
              )}
            </>
          }
        >
          <p>
            <b>{removeSent.productName}</b> đã gửi bếp. {kitchen ? 'Máy sẽ in phiếu HUỶ MÓN cho bếp.' : 'Nhớ báo bếp huỷ món.'}
          </p>
        </Modal>
      )}

      {moving && (
        <MoveTableModal
          from={table}
          tables={tables}
          onClose={() => setMoving(false)}
          onMove={async (to) => {
            const d = await run(() => window.pos.tables.move(table.id, to.id), `Không chuyển được ${w.seat}`);
            if (d === undefined) return;
            setMoving(false);
            if (d === null) {
              toast.show({ tone: 'info', title: 'Chưa đủ 1 phút — không tính tiền', description: `${table.name} trống lại.` });
              return onBack();
            }
            toast.success(to.order ? `Đã gộp vào ${to.name}` : `Đã chuyển sang ${to.name}`);
            onMoved(to.id);
          }}
        />
      )}

      {cancelling && (
        <Modal
          title={`Huỷ đơn ${table.name}?`}
          size="sm"
          onClose={() => setCancelling(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCancelling(false)}>
                Không
              </Button>
              <Button
                variant="danger"
                icon={XCircle}
                loading={busy}
                onClick={async () => {
                  const ok = await run(() => window.pos.tables.cancel(table.id, 'Huỷ tại bàn').then(() => true), 'Không huỷ được');
                  if (!ok) return;
                  setCancelling(false);
                  onOrdersChanged();
                  toast.show({ tone: 'info', title: `Đã huỷ đơn ${table.name}` });
                  onBack();
                }}
              >
                Huỷ đơn
              </Button>
            </>
          }
        >
          <p>Toàn bộ {w.item} của {w.seat} sẽ bị huỷ (không tính doanh thu, không trừ kho).{kitchen && ' Món đã gửi bếp sẽ in phiếu HUỶ MÓN.'}</p>
        </Modal>
      )}

      {editOptions && (
        <OptionPickerModal
          productName={editOptions.item.productName}
          basePrice={editOptions.item.unitPrice - optionsTotal(editOptions.item.options)}
          groups={editOptions.groups}
          current={editOptions.item.options}
          currentNote={editOptions.item.note}
          confirmLabel="Lưu"
          onConfirm={(options, note) => {
            const item = editOptions.item;
            setEditOptions(null);
            void update(item, { options, note });
          }}
          onClose={() => setEditOptions(null)}
        />
      )}

      {paying && detail && (
        <TablePayModal
          detail={detail}
          bankReady={hasBankAccount(settings)}
          onOpenSettings={onOpenSettings}
          onClose={() => setPaying(false)}
          onAddItem={(p) => void add(p)}
          onEditItem={(i) => void editDetail(i)}
          onPaid={(res) => {
            setPaying(false);
            if (res.order.status === 'pending_payment') {
              setDetail(res);
              setPendingQr(res);
              onOrdersChanged();
            } else void finish(res);
          }}
        />
      )}

      {pendingQr && hasBankAccount(settings) && (
        <VietQrPaymentModal
          detail={pendingQr}
          settings={settings}
          onPaid={(d) => {
            setPendingQr(null);
            void finish({ ...d, change: 0 });
          }}
          onCancelled={() => {
            setPendingQr(null);
            onOrdersChanged();
            toast.show({ tone: 'info', title: 'Đã huỷ mã chuyển khoản', description: `${table.name} quay lại đang phục vụ.` });
            void load();
          }}
          onError={(m) => toast.error('Lỗi', m)}
        />
      )}

      {done && <CheckoutSuccessModal result={done} printing={printing} onPrint={() => void printDone(done)} onNewOrder={onBack} />}
    </div>
  );
}
