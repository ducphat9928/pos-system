import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ShoppingBag, Store, WifiOff } from 'lucide-react';
import { readVnd, type DisplayState } from '@pos/shared-types';
import { formatVnd } from './money';
import { VietQrImage } from './VietQrImage';

/**
 * Màn hình phía khách (thiết bị quầy): chờ → giỏ hàng → mã VietQR → đã thanh toán.
 * Dùng cho màn hình thứ 2 của máy POS (desktop) và máy tính bảng / điện thoại làm "hộp QR + loa" (web /man-hinh-khach).
 * `speak`: đọc "Đã nhận … đồng" khi khách chuyển khoản xong (máy tính bảng có loa); màn hình thứ 2 tắt vì máy POS đã đọc.
 */
export function CustomerDisplay({ state, speak = false, offline = false }: { state: DisplayState | null; speak?: boolean; offline?: boolean }) {
  const [shown, setShown] = useState<DisplayState | null>(state);
  const lastPaid = useRef<string>('');

  // Đã thanh toán: giữ màn cảm ơn 10 giây rồi về màn chờ (kể cả khi máy POS không gửi trạng thái chờ)
  useEffect(() => {
    setShown(state);
    if (state?.kind !== 'paid') return;
    const t = setTimeout(() => setShown({ kind: 'idle', shopName: state.shopName }), 10_000);
    return () => clearTimeout(t);
  }, [state]);

  useEffect(() => {
    if (!speak || state?.kind !== 'paid' || state.method !== 'vietqr') return;
    const key = `${state.amount}-${Date.now() >> 12}`;
    if (lastPaid.current === key) return;
    lastPaid.current = key;
    announce(`Đã nhận ${readVnd(state.amount)}`);
  }, [state, speak]);

  const s = shown;
  return (
    <div className="cdisp">
      {offline && (
        <div className="cdisp__offline">
          <WifiOff size={16} /> Mất kết nối với máy bán hàng — đang thử lại…
        </div>
      )}
      {!s || s.kind === 'idle' ? (
        <div className="cdisp__center">
          <span className="cdisp__logo">
            <Store size={56} />
          </span>
          <h1>{s?.shopName || 'Xin chào quý khách'}</h1>
          <p>Cảm ơn quý khách đã ghé ủng hộ!</p>
        </div>
      ) : s.kind === 'cart' ? (
        <div className="cdisp__cart">
          <header>
            <ShoppingBag size={26} />
            <b>{s.shopName}</b>
            <span>{s.itemCount} món</span>
          </header>
          <ul>
            {s.lines.map((l, i) => (
              <li key={i}>
                <span className="cdisp__name">{l.name}</span>
                <span className="cdisp__qty">×{l.qty}</span>
                <b>{formatVnd(l.total)}</b>
              </li>
            ))}
          </ul>
          <footer>
            {s.discount > 0 && (
              <div className="cdisp__row">
                <span>Giảm giá</span>
                <span>−{formatVnd(s.discount)}đ</span>
              </div>
            )}
            <div className="cdisp__total">
              <span>Tổng cộng</span>
              <b>{formatVnd(s.total)}đ</b>
            </div>
          </footer>
        </div>
      ) : s.kind === 'qr' ? (
        <div className="cdisp__qr">
          <div className="cdisp__qr-title">Quét mã để thanh toán</div>
          <div className="cdisp__qr-img">
            <VietQrImage bankBin={s.bankBin} accountNo={s.accountNo} amount={s.amount} description={s.orderCode} size={360} />
          </div>
          <div className="cdisp__qr-amount">{formatVnd(s.amount)}đ</div>
          <div className="cdisp__qr-info">
            {s.bankName} · <span className="mono">{s.accountNo}</span>
            {s.accountName ? ` · ${s.accountName}` : ''}
          </div>
          <div className="cdisp__qr-info">
            Nội dung: <b className="mono">{s.orderCode}</b>
          </div>
        </div>
      ) : (
        <div className="cdisp__center cdisp__paid">
          <CheckCircle2 size={96} />
          <h1>Cảm ơn quý khách!</h1>
          <p className="cdisp__paid-amount">
            {s.method === 'vietqr' ? 'Đã nhận ' : 'Đã thanh toán '}
            {formatVnd(s.amount)}đ
          </p>
          {s.change > 0 && <p>Tiền thừa: {formatVnd(s.change)}đ</p>}
        </div>
      )}
    </div>
  );
}

/** Đọc bằng giọng tiếng Việt của máy; không có giọng tiếng Việt → tiếng "ting". */
function announce(text: string): void {
  try {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('vi'));
    if (voice) {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      return;
    }
  } catch {
    /* trình duyệt không có speechSynthesis */
  }
  chime();
}

function chime(): void {
  try {
    const ctx = new AudioContext();
    for (const [i, f] of [880, 1320].entries()) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.5);
    }
  } catch {
    /* không phát được âm thanh */
  }
}
