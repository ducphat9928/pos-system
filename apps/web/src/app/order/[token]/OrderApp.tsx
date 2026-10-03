'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, Clock, Minus, Plus, ShoppingBag, StickyNote, Utensils, XCircle } from 'lucide-react';

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  unit: string;
  categoryId: string | null;
  image: string | null;
}

export interface Menu {
  shop: { name: string };
  table: { name: string };
  open: boolean;
  categories: { id: string; name: string }[];
  items: MenuItem[];
}

interface Sent {
  id: string;
  status: 'new' | 'accepted' | 'rejected' | 'expired';
  reason?: string | null;
  items: { name: string; qty: number; note: string | null }[];
  total: number;
  at: number;
}

type Cart = Record<string, { qty: number; note: string }>;

const vnd = (n: number) => `${new Intl.NumberFormat('vi-VN').format(n)}đ`;
const POLL_MS = 4_000;
/** Lịch sử gọi món trên điện thoại này giữ 3 giờ (khách tải lại trang vẫn thấy). */
const KEEP_MS = 3 * 60 * 60_000;

function loadSent(key: string): Sent[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]') as Sent[];
    return list.filter((s) => Date.now() - s.at < KEEP_MS);
  } catch {
    return [];
  }
}
function saveSent(key: string, list: Sent[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* trình duyệt chặn lưu — vẫn dùng được trong phiên này */
  }
}

export function OrderApp({ token, menu }: { token: string; menu: Menu }) {
  const storeKey = `qr-order:${token}`;
  const [cart, setCart] = useState<Cart>({});
  const [sent, setSent] = useState<Sent[]>([]);
  const [view, setView] = useState<'menu' | 'cart'>('menu');
  const [note, setNote] = useState('');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const sections = useRef(new Map<string, HTMLElement>());

  useEffect(() => setSent(loadSent(storeKey)), [storeKey]);

  const byId = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
  const groups = useMemo(() => {
    const out = menu.categories.map((c) => ({ id: c.id, name: c.name, items: menu.items.filter((i) => i.categoryId === c.id) }));
    const known = new Set(menu.categories.map((c) => c.id));
    const rest = menu.items.filter((i) => !i.categoryId || !known.has(i.categoryId));
    if (rest.length) out.push({ id: '__other', name: out.length ? 'Món khác' : 'Thực đơn', items: rest });
    return out.filter((g) => g.items.length);
  }, [menu]);

  const lines = Object.entries(cart).filter(([id, l]) => l.qty > 0 && byId.has(id));
  const count = lines.reduce((n, [, l]) => n + l.qty, 0);
  const total = lines.reduce((s, [id, l]) => s + l.qty * byId.get(id)!.price, 0);

  const setQty = (id: string, qty: number) =>
    setCart((c) => {
      const next = { ...c };
      if (qty <= 0) delete next[id];
      else next[id] = { qty: Math.min(qty, 50), note: c[id]?.note ?? '' };
      return next;
    });

  // Hỏi trạng thái các lần gọi đang chờ quán xác nhận
  const pending = sent.filter((s) => s.status === 'new').map((s) => s.id).join(',');
  const poll = useCallback(async () => {
    const ids = pending.split(',').filter(Boolean);
    if (!ids.length) return;
    const updates = await Promise.all(
      ids.map((id) =>
        fetch(`/api/order/${encodeURIComponent(token)}/requests/${encodeURIComponent(id)}`)
          .then((r) => (r.ok ? (r.json() as Promise<{ id: string; status: Sent['status']; reason: string | null }>) : null))
          .catch(() => null),
      ),
    );
    setSent((list) => {
      const next = list.map((s) => {
        const u = updates.find((x) => x?.id === s.id);
        return u ? { ...s, status: u.status, reason: u.reason } : s;
      });
      saveSent(storeKey, next);
      return next;
    });
  }, [pending, token, storeKey]);

  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(t);
  }, [pending, poll]);

  const submit = async () => {
    if (!lines.length || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/order/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: lines.map(([productId, l]) => ({ productId, qty: l.qty, ...(l.note.trim() ? { note: l.note.trim() } : {}) })),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
        items?: { name: string; qty: number; note: string | null }[];
        total?: number;
      };
      if (!res.ok || !data.id) throw new Error(data.error ?? `Không gửi được (lỗi ${res.status})`);
      const entry: Sent = { id: data.id, status: 'new', items: data.items ?? [], total: data.total ?? total, at: Date.now() };
      const next = [entry, ...sent];
      setSent(next);
      saveSent(storeKey, next);
      setCart({});
      setNote('');
      setView('menu');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const jump = (id: string) => {
    setActiveCat(id);
    sections.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const header = (
    <header className="qo-bar">
      {view === 'cart' ? (
        <button type="button" className="qo-back" onClick={() => setView('menu')} aria-label="Quay lại thực đơn">
          <ChevronLeft size={22} />
        </button>
      ) : (
        <span className="qo-logo">
          <Utensils size={18} />
        </span>
      )}
      <div className="qo-bar__text">
        <div className="qo-bar__shop">{menu.shop.name}</div>
        <div className="qo-bar__table">{menu.table.name}</div>
      </div>
    </header>
  );

  if (!menu.open) {
    return (
      <div className="qo">
        {header}
        <div className="qo-empty">
          <Clock size={36} />
          <p>Quán đang tạm ngưng nhận gọi món qua QR. Vui lòng gọi nhân viên để gọi món.</p>
        </div>
      </div>
    );
  }

  if (view === 'cart') {
    return (
      <div className="qo">
        {header}
        <main className="qo-main">
          <h2 className="qo-h2">Món đã chọn</h2>
          <ul className="qo-cart">
            {lines.map(([id, l]) => {
              const item = byId.get(id)!;
              return (
                <li key={id} className="qo-cart__line">
                  <div className="qo-cart__row">
                    <div className="qo-cart__info">
                      <div className="qo-item__name">{item.name}</div>
                      <div className="qo-item__price">{vnd(item.price * l.qty)}</div>
                    </div>
                    <Stepper qty={l.qty} onChange={(q) => setQty(id, q)} />
                  </div>
                  {noteFor === id || l.note ? (
                    <input
                      className="qo-input"
                      autoFocus={noteFor === id}
                      maxLength={100}
                      placeholder="Ghi chú: ít đá, không hành…"
                      value={l.note}
                      onChange={(e) => setCart((c) => ({ ...c, [id]: { ...c[id]!, note: e.target.value } }))}
                    />
                  ) : (
                    <button type="button" className="qo-link" onClick={() => setNoteFor(id)}>
                      <StickyNote size={14} /> Thêm ghi chú
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <label className="qo-label">
            Ghi chú cho quán
            <textarea className="qo-input" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Không bắt buộc" />
          </label>
          {error && <div className="qo-error">{error}</div>}
          <p className="qo-muted">Giá tạm tính theo thực đơn. Thanh toán với nhân viên khi dùng xong.</p>
        </main>
        <div className="qo-footer">
          <button type="button" className="qo-primary" disabled={!lines.length || sending} onClick={() => void submit()}>
            {sending ? 'Đang gửi…' : `Gửi gọi món · ${vnd(total)}`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="qo">
      {header}
      {groups.length > 1 && (
        <nav className="qo-cats">
          {groups.map((g) => (
            <button key={g.id} type="button" className={`qo-cat${activeCat === g.id ? ' qo-cat--active' : ''}`} onClick={() => jump(g.id)}>
              {g.name}
            </button>
          ))}
        </nav>
      )}
      <main className="qo-main">
        {sent.length > 0 && (
          <section className="qo-sent">
            <h2 className="qo-h2">Món bạn đã gọi</h2>
            {sent.map((s) => (
              <div key={s.id} className={`qo-sent__card qo-sent__card--${s.status}`}>
                <div className="qo-sent__status">
                  {s.status === 'new' && (
                    <>
                      <Clock size={16} /> Đang chờ quán xác nhận…
                    </>
                  )}
                  {s.status === 'accepted' && (
                    <>
                      <CheckCircle2 size={16} /> Quán đã nhận món
                    </>
                  )}
                  {s.status === 'rejected' && (
                    <>
                      <XCircle size={16} /> Quán chưa nhận được{s.reason ? `: ${s.reason}` : ''}
                    </>
                  )}
                  {s.status === 'expired' && (
                    <>
                      <XCircle size={16} /> Hết hạn — vui lòng gọi nhân viên
                    </>
                  )}
                </div>
                <div className="qo-sent__items">
                  {s.items.map((i, k) => (
                    <span key={k}>
                      {i.qty} × {i.name}
                      {i.note ? ` (${i.note})` : ''}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {groups.length === 0 && (
          <div className="qo-empty">
            <Utensils size={36} />
            <p>Quán chưa có món trên thực đơn. Vui lòng gọi nhân viên.</p>
          </div>
        )}
        {groups.map((g) => (
          <section
            key={g.id}
            className="qo-section"
            ref={(el) => {
              if (el) sections.current.set(g.id, el);
            }}
          >
            {groups.length > 1 && <h2 className="qo-h2">{g.name}</h2>}
            <ul className="qo-list">
              {g.items.map((item) => {
                const qty = cart[item.id]?.qty ?? 0;
                return (
                  <li key={item.id} className="qo-item">
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- ảnh món qua route handler, không dùng next/image
                      <img className="qo-item__img" src={`/api/order/${encodeURIComponent(token)}/images/${item.image}`} alt="" loading="lazy" />
                    ) : (
                      <span className="qo-item__img qo-item__img--none">
                        <Utensils size={20} />
                      </span>
                    )}
                    <div className="qo-item__info">
                      <div className="qo-item__name">{item.name}</div>
                      <div className="qo-item__price">
                        {vnd(item.price)}
                        {item.unit ? <span className="qo-muted"> / {item.unit}</span> : null}
                      </div>
                    </div>
                    {qty > 0 ? (
                      <Stepper qty={qty} onChange={(q) => setQty(item.id, q)} />
                    ) : (
                      <button type="button" className="qo-add" aria-label={`Thêm ${item.name}`} onClick={() => setQty(item.id, 1)}>
                        <Plus size={20} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
      {count > 0 && (
        <div className="qo-footer">
          <button type="button" className="qo-primary" onClick={() => setView('cart')}>
            <ShoppingBag size={18} />
            <span>{count} món</span>
            <span className="qo-primary__sep" />
            <span>Xem & gửi · {vnd(total)}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Stepper({ qty, onChange }: { qty: number; onChange: (q: number) => void }) {
  return (
    <div className="qo-stepper">
      <button type="button" aria-label="Bớt" onClick={() => onChange(qty - 1)}>
        <Minus size={18} />
      </button>
      <span>{qty}</span>
      <button type="button" aria-label="Thêm" disabled={qty >= 50} onClick={() => onChange(qty + 1)}>
        <Plus size={18} />
      </button>
    </div>
  );
}
