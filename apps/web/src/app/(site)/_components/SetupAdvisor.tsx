'use client';

import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { SHOP_SCALE_KEYS, SHOP_SCALES, SHOP_TYPE_KEYS, SHOP_TYPES, type DeviceKind, type ShopScale, type ShopType } from '@pos/shared-types';
import { formatVnd } from '@pos/ui/utils';
import type { PublicPlan } from '../_data';
import { LEAD_PREFILL_EVENT, type LeadPrefill } from './LeadForm';

const DEVICE_LABEL: Record<DeviceKind, string> = {
  printer_k80: 'Máy in bill K80',
  printer_label: 'Máy in tem',
  scanner: 'Máy quét mã vạch',
  cash_drawer: 'Két đựng tiền',
  pos_pc: 'Máy POS cảm ứng',
  display: 'Màn hình phụ cho khách',
  iot: 'Hộp QR + loa báo tiền',
  other: 'Thiết bị khác',
  paper: 'Giấy in nhiệt',
  label_paper: 'Giấy in tem',
  accessory: 'Phụ kiện',
};

/**
 * Gợi ý cấu hình theo loại cửa hàng + quy mô — cùng bảng gợi ý Admin dùng khi tạo shop (shared-types/shop-types.ts).
 * Chỉ nêu gói + loại thiết bị; giá thiết bị báo khi tư vấn (theo mẫu máy còn hàng).
 */
export function SetupAdvisor({ plans }: { plans: PublicPlan[] }) {
  const [type, setType] = useState<ShopType>('cafe');
  const [scale, setScale] = useState<ShopScale>('small');
  const preset = SHOP_TYPES[type];
  const plan = plans.find((p) => p.code === preset.plans[scale]);
  const kit = preset.devices[scale];
  const printers = kit.find(([k]) => k === 'printer_k80')?.[1] ?? 0;

  return (
    <div className="advisor">
      <div className="advisor__pick">
        <div className="advisor__label">Cửa hàng của bạn là</div>
        <div className="advisor__types">
          {SHOP_TYPE_KEYS.filter((k) => k !== 'other').map((k) => (
            <button key={k} type="button" className={k === type ? 'is-on' : undefined} onClick={() => setType(k)} aria-pressed={k === type}>
              <span aria-hidden>{SHOP_TYPES[k].emoji}</span> {SHOP_TYPES[k].label}
            </button>
          ))}
        </div>
        <div className="advisor__label">Quy mô</div>
        <div className="pill-tabs" role="tablist" aria-label="Quy mô">
          {SHOP_SCALE_KEYS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={s === scale} onClick={() => setScale(s)}>
              {SHOP_SCALES[s].label}
            </button>
          ))}
        </div>
        <p className="advisor__hint">{SHOP_SCALES[scale].hint}</p>
      </div>

      <div className="advisor__result plan">
        <div className="advisor__badge">
          <Sparkles size={15} /> Gợi ý cho {preset.label.toLowerCase()} · quy mô {SHOP_SCALES[scale].label.toLowerCase()}
        </div>
        <h3>{plan?.name ?? preset.plans[scale]}</h3>
        {plan && (
          <>
            <div className="plan__price">
              {formatVnd(plan.priceMonthly)}
              <sup>đ</sup>
              <span>/tháng</span>
            </div>
            <div className="plan__save">Đóng năm {formatVnd(plan.priceYearly)}đ (tặng 2 tháng)</div>
          </>
        )}
        <ul className="plan__list">
          {kit.map(([k, n]) => (
            <li key={k}>
              <Check size={17} />
              {n} × {DEVICE_LABEL[k]}
            </li>
          ))}
          {printers > 0 && (
            <li>
              <Check size={17} />
              {printers * 10} cuộn giấy in nhiệt để bán ngay
            </li>
          )}
        </ul>
        <a
          href="#lien-he"
          className="site-btn site-btn--primary site-btn--block"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent<LeadPrefill>(LEAD_PREFILL_EVENT, {
                detail: { need: 'quote', shopType: type, message: `Quy mô ${SHOP_SCALES[scale].label.toLowerCase()} — gợi ý ${plan?.name ?? ''}: ${kit.map(([k, n]) => `${n} ${DEVICE_LABEL[k].toLowerCase()}`).join(', ')}` },
              }),
            )
          }
        >
          Nhận báo giá thiết bị
        </a>
        <p className="advisor__note">Thiết bị bán đứt, bảo hành theo hãng. Đã có sẵn máy tính, máy in, máy quét mã? Kỹ thuật hỗ trợ cài đặt, kết nối từ xa miễn phí — chỉ mua phần còn thiếu.</p>
      </div>
    </div>
  );
}
