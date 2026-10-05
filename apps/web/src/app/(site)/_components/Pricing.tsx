'use client';

import { useState } from 'react';
import { CalendarCheck, Check, Gift, Landmark, Lock, ReceiptText, ShieldCheck, Store, Utensils } from 'lucide-react';
import { formatVnd } from '@pos/ui/utils';
import type { PublicPlan } from '../_data';

type Cycle = 'monthly' | 'semiannual' | 'yearly';

// Chỉ liệt kê tính năng đã có trong app (KDS, định lượng, hoa hồng, Zalo OA chưa làm → không quảng cáo).
// Kết nối ngân hàng (bankWebhook, tts) là dịch vụ thêm có phí bên thứ ba → ghi riêng dưới bảng giá, không tính vào gói.
const FEATURE_TEXT: Record<string, string> = {
  serialTracking: 'Quản lý Serial / IMEI, bảo hành',
  batchExpiry: 'Lô / hạn dùng',
  tableMap: 'Sơ đồ bàn / phòng',
  kitchenPrint: 'In phiếu bếp / bar',
  qrOrder: 'Khách quét QR tại bàn tự gọi món',
  payroll: 'Chấm công, tính lương nhân viên',
  timeBilling: 'Tính tiền theo giờ (karaoke, bida, phòng game)',
  reservations: 'Đặt bàn / phòng, lịch hẹn nail – spa, tiền cọc',
};

const price = (p: PublicPlan, c: Cycle) => (c === 'monthly' ? p.priceMonthly : c === 'semiannual' ? p.priceSemiannual : p.priceYearly);
const months = { monthly: 1, semiannual: 6, yearly: 12 } as const;
const per = { monthly: '/tháng', semiannual: '/6 tháng', yearly: '/năm' } as const;

export function Pricing({ plans }: { plans: PublicPlan[] }) {
  const [vertical, setVertical] = useState<'retail' | 'fnb'>('retail');
  const [cycle, setCycle] = useState<Cycle>('yearly');
  const shown = plans.filter((p) => p.vertical === vertical);
  const top = shown[shown.length - 1];
  const yearlySave = top ? top.priceMonthly * 12 - top.priceYearly : 0;

  return (
    <div className="pricing">
      <div className="pricing__toggles">
        <div className="pill-tabs" role="tablist" aria-label="Ngành hàng">
          <button type="button" role="tab" aria-selected={vertical === 'retail'} onClick={() => setVertical('retail')}>
            <Store size={17} /> Bán lẻ & linh kiện
          </button>
          <button type="button" role="tab" aria-selected={vertical === 'fnb'} onClick={() => setVertical('fnb')}>
            <Utensils size={17} /> F&B / Spa / Nail
          </button>
        </div>
        <div className="pill-tabs" role="tablist" aria-label="Chu kỳ thanh toán">
          {(['monthly', 'semiannual', 'yearly'] as const).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cycle === c} onClick={() => setCycle(c)}>
              {c === 'monthly' ? 'Tháng' : c === 'semiannual' ? '6 tháng' : 'Năm'}
              {c === 'yearly' && <span className="pill-tabs__badge">Tặng 2 tháng</span>}
            </button>
          ))}
        </div>
      </div>

      {cycle === 'yearly' && (
        <div className="pricing__why">
          <h3>Vì sao nên đóng theo năm?</h3>
          <ul>
            <li>
              <Gift size={20} />
              <span>
                <b>Tặng 2 tháng</b> — trả 10 tháng dùng 12 tháng{yearlySave > 0 ? `, tiết kiệm tới ${formatVnd(yearlySave)}đ` : ''}.
              </span>
            </li>
            <li>
              <Lock size={20} />
              <span>
                <b>Giữ nguyên giá</b> cả năm, không bị ảnh hưởng nếu bảng giá điều chỉnh.
              </span>
            </li>
            <li>
              <CalendarCheck size={20} />
              <span>
                <b>Không lo quên gia hạn</b> giữa mùa bán đông khách — máy không bị nhắc khoá.
              </span>
            </li>
            <li>
              <ReceiptText size={20} />
              <span>
                <b>Một lần chuyển khoản</b>, một hoá đơn — kế toán gọn nhẹ.
              </span>
            </li>
          </ul>
        </div>
      )}

      <div className="pricing__plans">
        {shown.map((p) => {
          const hot = p === top && shown.length > 1;
          const extra = Object.entries(p.features)
            .filter(([k, v]) => v && FEATURE_TEXT[k])
            .map(([k]) => FEATURE_TEXT[k]!);
          const save = p.priceMonthly * months[cycle] - price(p, cycle);
          return (
            <div key={p.code} className={hot ? 'plan plan--hot' : 'plan'}>
              {hot && <span className="plan__ribbon">Đáng tiền nhất</span>}
              <h3>{p.name}</h3>
              <p className="plan__desc">{p.description}</p>
              <div className="plan__price">
                {formatVnd(price(p, cycle))}
                <sup>đ</sup>
                <span>{per[cycle]}</span>
              </div>
              <div className="plan__save">{cycle !== 'monthly' && save > 0 ? `Tiết kiệm ${formatVnd(save)}đ so với đóng tháng` : `≈ ${formatVnd(Math.round(price(p, cycle) / months[cycle] / 1000) * 1000)}đ mỗi tháng`}</div>
              <a href="#lien-he" className={hot ? 'site-btn site-btn--primary site-btn--block' : 'site-btn site-btn--outline site-btn--block'}>
                Dùng thử 7 ngày
              </a>
              <ul className="plan__list">
                <li>
                  <Check size={17} />
                  {p.limits.maxPosDevices ? `Tối đa ${p.limits.maxPosDevices} máy bán hàng` : 'Không giới hạn máy bán hàng'} · 1 cửa hàng
                </li>
                {p.limits.maxStaff != null && (
                  <li>
                    <Check size={17} />
                    {p.limits.maxStaff > 0 ? `Chủ shop + ${p.limits.maxStaff} tài khoản thu ngân` : '1 tài khoản toàn quyền: bán hàng, kho, thu chi, báo cáo'}
                  </li>
                )}
                <li>
                  <Check size={17} />
                  VietQR động, in bill K80, xuất Excel
                </li>
                <li>
                  <Check size={17} />
                  Bán trên máy tính, điện thoại, máy POS
                </li>
                {p.features['cloudSync'] !== false && (
                  <li>
                    <Check size={17} />
                    Đồng bộ cloud + cổng chủ cửa hàng
                  </li>
                )}
                {extra.map((f) => (
                  <li key={f}>
                    <Check size={17} />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <p className="pricing__fine">
        <Landmark size={16} /> Dịch vụ thêm: kết nối tài khoản ngân hàng để tiền về là đơn tự xác nhận, máy bán hàng đọc “Đã nhận … đồng” — phí đơn vị kết nối
        ngân hàng do cửa hàng trả trực tiếp, liên hệ để được cài. Chưa cần thì dùng loa thanh toán miễn phí của ngân hàng.
      </p>
      <p className="pricing__fine">
        <ShieldCheck size={16} /> Không phí khởi tạo · quá hạn vẫn có 3 ngày ân hạn · dữ liệu luôn thuộc về shop, được bảo lưu 12 tháng khi tạm nghỉ — xuất Excel bất cứ lúc nào.
      </p>
    </div>
  );
}
