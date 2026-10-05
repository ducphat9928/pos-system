/**
 * Minh hoạ dựng bằng HTML/CSS (giao diện thu nhỏ của chính app) — nhẹ, nét trên mọi màn hình, không cần ảnh.
 * Các thẻ "nổi" quanh khung chính giống phong cách landing của Sapo.
 */
import {
  BadgeCheck,
  Banknote,
  Bluetooth,
  CheckCircle2,
  Cloud,
  Laptop,
  Monitor,
  Printer,
  QrCode,
  ScanBarcode,
  ShieldCheck,
  Smartphone,
  Store,
  TabletSmartphone,
  Undo2,
  WifiOff,
} from 'lucide-react';

const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n);

/** Trang chủ: màn bán hàng + thẻ "tiền về", doanh thu, mất mạng vẫn bán. */
export function HeroPos() {
  const items = [
    ['Cà phê sữa đá', 2, 25000],
    ['Bánh mì xíu mại', 1, 30000],
    ['Trà đào cam sả', 1, 35000],
  ] as const;
  const total = items.reduce((s, [, q, p]) => s + q * p, 0);
  return (
    <div className="mock">
      <div className="mock-window">
        <div className="mock-window__bar">
          <i />
          <i />
          <i />
          <span>Bán hàng · Quầy 1</span>
        </div>
        <div className="mock-pos">
          <div className="mock-pos__grid">
            {['Cà phê', 'Bánh mì', 'Trà đào', 'Nước suối', 'Sinh tố', 'Bạc xỉu'].map((n, i) => (
              <div key={n} className={i < 3 ? 'mock-tile mock-tile--on' : 'mock-tile'}>
                <span />
                {n}
              </div>
            ))}
          </div>
          <div className="mock-pos__cart">
            {items.map(([n, q, p]) => (
              <div key={n} className="mock-line">
                <span>
                  {n} <em>×{q}</em>
                </span>
                <b>{vnd(q * p)}</b>
              </div>
            ))}
            <div className="mock-line mock-line--total">
              <span>Tổng</span>
              <b>{vnd(total)}đ</b>
            </div>
            <div className="mock-pay">
              <span className="mock-pay__qr">
                <QrCode size={46} />
              </span>
              <span>
                <b>VietQR</b>
                <small>đúng số tiền từng đơn</small>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="mock-float mock-float--tr">
        <span className="mock-float__icon mock-float__icon--green">
          <CheckCircle2 size={18} />
        </span>
        <span>
          <b>Đã thanh toán {vnd(total)}đ</b>
          <small>In bill · trừ kho · vào sổ quỹ</small>
        </span>
      </div>
      <div className="mock-float mock-float--br mock-stats">
        <small>Doanh thu hôm nay</small>
        <b>4.250.000đ</b>
        <div className="mock-bars">
          {[40, 65, 35, 80, 55, 95, 70].map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <div className="mock-float mock-float--bl">
        <span className="mock-float__icon mock-float__icon--amber">
          <WifiOff size={18} />
        </span>
        <span>
          <b>Mất mạng vẫn bán</b>
          <small>Có mạng tự đồng bộ</small>
        </span>
      </div>
    </div>
  );
}

/** Hợp kênh: các điểm bán nối về một kho dữ liệu trên cloud. */
export function HeroChannels() {
  const nodes = [
    { icon: Laptop, label: 'Máy tính tiền', cls: 'tl' },
    { icon: Smartphone, label: 'Điện thoại', cls: 'tr' },
    { icon: TabletSmartphone, label: 'Máy POS cầm tay', cls: 'bl' },
    { icon: QrCode, label: 'QR gọi món tại bàn', cls: 'br' },
  ];
  return (
    <div className="mock mock-hub">
      <svg className="mock-hub__lines" viewBox="0 0 400 320" aria-hidden>
        <path d="M200 160 L70 60 M200 160 L330 60 M200 160 L70 260 M200 160 L330 260" />
      </svg>
      <div className="mock-hub__center">
        <Cloud size={30} />
        <b>Một kho · một sổ</b>
        <small>Tồn kho, đơn, khách hàng đồng bộ</small>
      </div>
      {nodes.map(({ icon: Icon, label, cls }) => (
        <div key={label} className={`mock-hub__node mock-hub__node--${cls}`}>
          <Icon size={22} />
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Thiết bị bán hàng: bộ thiết bị quầy. */
export function HeroDevices() {
  const devs = [
    { icon: Monitor, label: 'Máy POS cảm ứng' },
    { icon: Printer, label: 'Máy in bill K80' },
    { icon: TabletSmartphone, label: 'POS cầm tay Sunmi' },
    { icon: ScanBarcode, label: 'Máy quét mã vạch' },
    { icon: Banknote, label: 'Két đựng tiền' },
    { icon: Bluetooth, label: 'Máy in Bluetooth' },
  ];
  return (
    <div className="mock">
      <div className="mock-devices">
        {devs.map(({ icon: Icon, label }) => (
          <div key={label} className="mock-device">
            <span>
              <Icon size={30} />
            </span>
            {label}
          </div>
        ))}
      </div>
      <div className="mock-float mock-float--tr">
        <span className="mock-float__icon mock-float__icon--green">
          <ShieldCheck size={18} />
        </span>
        <span>
          <b>Bảo hành theo hãng</b>
          <small>Tra cứu theo serial</small>
        </span>
      </div>
    </div>
  );
}

/** Chăm sóc khách hàng: hồ sơ khách + lịch sử mua + bảo hành. */
export function HeroCustomers() {
  return (
    <div className="mock">
      <div className="mock-window mock-window--narrow">
        <div className="mock-window__bar">
          <i />
          <i />
          <i />
          <span>Khách hàng</span>
        </div>
        <div className="mock-cust">
          <div className="mock-cust__head">
            <span className="mock-avatar">H</span>
            <span>
              <b>Chị Hoa</b>
              <small>0909 123 456 · 12 lần mua</small>
            </span>
          </div>
          {[
            ['HD2610030401', 'SSD Samsung 990 EVO 1TB', '1.200.000'],
            ['HD2609120215', 'RAM Kingston 16GB', '890.000'],
            ['HD2608050107', 'Chuột Logitech G102', '390.000'],
          ].map(([code, name, total]) => (
            <div key={code} className="mock-line mock-line--order">
              <span>
                {name}
                <small>{code}</small>
              </span>
              <b>{total}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="mock-float mock-float--tr">
        <span className="mock-float__icon mock-float__icon--blue">
          <BadgeCheck size={18} />
        </span>
        <span>
          <b>Còn bảo hành 34 tháng</b>
          <small>S/N S7KGNJ0X123456</small>
        </span>
      </div>
      <div className="mock-float mock-float--bl">
        <span className="mock-float__icon mock-float__icon--green">
          <Undo2 size={18} />
        </span>
        <span>
          <b>Đổi / trả hàng</b>
          <small>Hoàn tiền, nhập lại kho</small>
        </span>
      </div>
    </div>
  );
}

/** Minh hoạ nhỏ cho các khối Split. */
export function MiniCard({ icon: Icon, title, lines }: { icon: typeof Store; title: string; lines: [string, string][] }) {
  return (
    <div className="mock-mini">
      <div className="mock-mini__head">
        <span className="mock-float__icon mock-float__icon--blue">
          <Icon size={18} />
        </span>
        <b>{title}</b>
      </div>
      {lines.map(([k, v]) => (
        <div key={k} className="mock-line">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

