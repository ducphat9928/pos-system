'use client';

import { useState } from 'react';
import { BadgeCheck, Cpu, MessageCircle, Phone, QrCode, ReceiptText, ShieldCheck, Store, Utensils, WifiOff } from 'lucide-react';
import { Segmented } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';

export interface PublicPlan {
  code: string;
  name: string;
  vertical: 'retail' | 'fnb';
  description: string | null;
  priceMonthly: number;
  priceSemiannual: number;
  priceYearly: number;
  limits: { maxPosDevices?: number | null; maxStaff?: number | null };
  features: Record<string, boolean>;
}

type Cycle = 'monthly' | 'semiannual' | 'yearly';

const POINTS = [
  { icon: BadgeCheck, title: 'Không phí khởi tạo', text: 'Tự cài app trong 3 phút — không tốn 1–2 triệu tiền “triển khai”.' },
  { icon: ReceiptText, title: 'Đóng theo tháng', text: 'Shop mới mở không phải bỏ cục tiền lớn. Đóng năm được tặng 2 tháng.' },
  { icon: QrCode, title: 'VietQR động', text: 'Mã QR đúng số tiền từng đơn. Gói Nâng cao: tiền về là đơn tự xác nhận, loa đọc “Đã nhận … đồng”.' },
  { icon: WifiOff, title: 'Mất mạng vẫn bán', text: 'Dữ liệu nằm trên máy, có mạng tự đồng bộ cloud. In bill K80 ngay tại quầy.' },
];

const COMBOS = [
  {
    name: 'Tiết kiệm',
    note: 'Tận dụng laptop / PC sẵn có',
    hardware: 'Máy in bill K80 USB + ngăn kéo đựng tiền',
    hardwarePrice: 1_350_000,
    plan: 'retail_basic',
  },
  {
    name: 'F&B / Spa đầy đủ',
    note: 'Quán cafe, quán ăn, spa',
    hardware: 'Máy POS cảm ứng + máy in K80 LAN (in bếp) + két tiền',
    hardwarePrice: 4_800_000,
    plan: 'fnb_basic',
  },
];

const FEATURE_TEXT: Record<string, string> = {
  bankWebhook: 'Tiền về tự xác nhận đơn',
  tts: 'Loa đọc tiền chuyển khoản',
  serialTracking: 'Quản lý Serial / IMEI',
  batchExpiry: 'Lô / hạn dùng',
  zaloOa: 'Zalo OA',
  tableMap: 'Sơ đồ bàn / phòng',
  kitchenPrint: 'In phiếu bếp / bar',
  qrOrder: 'Khách quét QR tại bàn tự gọi món',
  kds: 'Màn hình bếp (KDS)',
  recipes: 'Định lượng nguyên liệu',
  commissions: 'Hoa hồng thợ / KTV',
};

const price = (p: PublicPlan, c: Cycle) => (c === 'monthly' ? p.priceMonthly : c === 'semiannual' ? p.priceSemiannual : p.priceYearly);
const per = { monthly: '/tháng', semiannual: '/6 tháng', yearly: '/năm' } as const;

export function Landing({ plans, contactPhone, contactZalo }: { plans: PublicPlan[]; contactPhone: string; contactZalo: string }) {
  const [vertical, setVertical] = useState<'retail' | 'fnb'>('retail');
  const [cycle, setCycle] = useState<Cycle>('yearly');
  const shown = plans.filter((p) => p.vertical === vertical);
  const byCode = new Map(plans.map((p) => [p.code, p]));

  return (
    <div className="landing">
      <header className="landing__nav">
        <div className="row" style={{ gap: 10 }}>
          <div className="sidebar__logo">
            <Cpu size={20} />
          </div>
          <b>POS Linh kiện</b>
        </div>
        <nav className="row" style={{ gap: 18 }}>
          <a href="#bang-gia">Bảng giá</a>
          <a href="#combo">Combo thiết bị</a>
          <a href="#lien-he">Liên hệ</a>
        </nav>
      </header>

      <section className="landing__hero">
        <h1>
          Phần mềm bán hàng <span className="landing__accent">giá tốt</span> cho shop nhỏ
        </h1>
        <p>Bán nhanh, in bill K80, VietQR động, chạy cả khi mất mạng. Từ {formatVnd(byCode.get('retail_basic')?.priceMonthly ?? 99000)}đ/tháng — dùng thử 14 ngày miễn phí.</p>
        <div className="row" style={{ gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <a className="ui-btn ui-btn--primary ui-btn--lg" href="#lien-he">
            Dùng thử 14 ngày
          </a>
          <a className="ui-btn ui-btn--secondary ui-btn--lg" href="#bang-gia">
            Xem bảng giá
          </a>
        </div>
      </section>

      <section className="landing__points">
        {POINTS.map(({ icon: Icon, title, text }) => (
          <div key={title} className="landing__point">
            <Icon size={22} />
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        ))}
      </section>

      <section id="bang-gia" className="landing__section">
        <h2>Bảng giá</h2>
        <div className="landing__toggles">
          <Segmented
            value={vertical}
            onChange={setVertical}
            items={[
              {
                id: 'retail',
                label: (
                  <span className="row" style={{ gap: 6 }}>
                    <Store size={16} /> Bán lẻ & thiết bị
                  </span>
                ),
              },
              {
                id: 'fnb',
                label: (
                  <span className="row" style={{ gap: 6 }}>
                    <Utensils size={16} /> F&B / Spa / Nail
                  </span>
                ),
              },
            ]}
          />
          <Segmented
            value={cycle}
            onChange={setCycle}
            items={[
              { id: 'monthly', label: 'Tháng' },
              { id: 'semiannual', label: '6 tháng' },
              { id: 'yearly', label: 'Năm (tặng 2 tháng)' },
            ]}
          />
        </div>
        <div className="landing__plans">
          {shown.map((p, i) => {
            const extra = Object.entries(p.features)
              .filter(([k, v]) => v && FEATURE_TEXT[k])
              .map(([k]) => FEATURE_TEXT[k]!);
            return (
              <div key={p.code} className={i === shown.length - 1 ? 'landing__plan landing__plan--hot' : 'landing__plan'}>
                <h3>{p.name}</h3>
                <div className="landing__price">
                  {formatVnd(price(p, cycle))}đ<span>{per[cycle]}</span>
                </div>
                {cycle !== 'monthly' && (
                  <div className="landing__save">tiết kiệm {formatVnd(p.priceMonthly * (cycle === 'yearly' ? 12 : 6) - price(p, cycle))}đ so với đóng tháng</div>
                )}
                <p className="muted">{p.description}</p>
                <ul>
                  <li>
                    {p.limits.maxPosDevices ? `Tối đa ${p.limits.maxPosDevices} máy POS` : 'Không giới hạn máy POS'} · 1 cửa hàng
                  </li>
                  <li>VietQR động, in bill K80, xuất Excel</li>
                  {p.features['cloudSync'] !== false && <li>Đồng bộ cloud + cổng chủ cửa hàng</li>}
                  {extra.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <p className="muted landing__fine">
          <ShieldCheck size={15} /> Quá hạn vẫn có 3 ngày ân hạn; dữ liệu bán hàng luôn thuộc về shop — xuất Excel bất cứ lúc nào, kể cả khi ngưng dùng.
        </p>
      </section>

      <section id="combo" className="landing__section">
        <h2>Combo khởi đầu</h2>
        <p className="muted" style={{ textAlign: 'center' }}>
          Bán đứt thiết bị (không cho thuê, không giữ cọc), bảo hành theo hãng.
        </p>
        <div className="landing__plans">
          {COMBOS.map((c) => {
            const plan = byCode.get(c.plan);
            const software = plan?.priceYearly ?? 0;
            return (
              <div key={c.name} className="landing__plan">
                <h3>{c.name}</h3>
                <div className="muted">{c.note}</div>
                <div className="landing__price">{formatVnd(c.hardwarePrice + software)}đ</div>
                <ul>
                  <li>
                    {c.hardware}: {formatVnd(c.hardwarePrice)}đ
                  </li>
                  <li>
                    {plan?.name ?? c.plan} 1 năm: {formatVnd(software)}đ
                  </li>
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section id="lien-he" className="landing__section landing__contact">
        <h2>Dùng thử 14 ngày miễn phí</h2>
        <p>Nhắn Zalo hoặc gọi để nhận mã kích hoạt — cài đặt từ xa qua UltraViewer trong 10 phút.</p>
        <div className="row" style={{ gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          {contactZalo && (
            <a className="ui-btn ui-btn--primary ui-btn--lg" href={contactZalo} target="_blank" rel="noreferrer">
              <MessageCircle size={18} /> Nhắn Zalo
            </a>
          )}
          {contactPhone && (
            <span className="ui-btn ui-btn--secondary ui-btn--lg">
              <Phone size={18} /> {contactPhone}
            </span>
          )}
          {!contactPhone && !contactZalo && <span className="muted">(Chủ dự án điền PUBLIC_CONTACT_PHONE / PUBLIC_CONTACT_ZALO trong apps/web/.env.local)</span>}
        </div>
      </section>
    </div>
  );
}
