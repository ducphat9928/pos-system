'use client';

import { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  defaultModel,
  quoteHardwareTotal,
  quoteModelName,
  SHOP_SCALE_KEYS,
  SHOP_SCALES,
  SHOP_TYPE_KEYS,
  SHOP_TYPES,
  suggestSetup,
  type BillingCycle,
  type HardwareQuote,
  type QuoteItem,
  type ShopScale,
  type ShopType,
} from '@pos/shared-types';
import Link from 'next/link';
import { Alert, Button, cx, formatVnd, IconButton, MoneyInput, NumberInput, Segmented, Select } from '@pos/ui';
import { DEVICE_TYPE, type DeviceModel, type DeviceType, type Plan } from '@/lib/types';

const PRICE_KEY = { monthly: 'priceMonthly', semiannual: 'priceSemiannual', yearly: 'priceYearly' } as const;
const CYCLE_SHORT: Record<BillingCycle, string> = { monthly: '1 tháng', semiannual: '6 tháng', yearly: '1 năm' };

interface Props {
  plans: Plan[];
  models: DeviceModel[];
  initial?: { shopType: ShopType; shopScale: ShopScale; preferredPlanId: string | null; hardwareQuote: HardwareQuote | null };
}

/**
 * Loại hình + quy mô → gợi ý gói cước và thiết bị (giá theo danh mục Mẫu máy), tự cộng chi phí khởi đầu.
 * Chọn loại hình / quy mô là tự áp gợi ý; mọi dòng sửa lại được; "Gợi ý cấu hình" để áp lại từ đầu.
 * Ghi ra input ẩn cho server action (form không kiểm soát).
 */
export function ShopSetupFields({ plans, models, initial }: Props) {
  const [shopType, setShopType] = useState<ShopType>(initial?.shopType ?? 'other');
  const [scale, setScale] = useState<ShopScale>(initial?.shopScale ?? 'small');
  const [planId, setPlanId] = useState(initial?.preferredPlanId ?? '');
  const [cycle, setCycle] = useState<BillingCycle>(initial?.hardwareQuote?.cycle ?? 'yearly');
  const [items, setItems] = useState<QuoteItem[]>(initial?.hardwareQuote?.items ?? []);
  const [suggested, setSuggested] = useState<{ planCode: string; key: string } | null>(null);

  const apply = (t: ShopType, s: ShopScale) => {
    const r = suggestSetup(t, s, models, DEVICE_TYPE);
    setPlanId(plans.find((p) => p.code === r.planCode)?.id ?? '');
    setItems(r.items);
    setSuggested({ planCode: r.planCode, key: `${t}:${s}` });
  };

  const plan = plans.find((p) => p.id === planId);
  const planPrice = plan ? plan[PRICE_KEY[cycle]] : 0;
  const hardware = quoteHardwareTotal(items);
  const edited = suggested?.key !== `${shopType}:${scale}`;

  const setItem = (i: number, patch: Partial<QuoteItem>) => setItems((list) => list.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const pickModel = (i: number, modelId: string) => {
    const m = models.find((x) => x.id === modelId);
    if (m) setItem(i, { modelId: m.id, type: m.type, name: quoteModelName(m), unitPrice: m.salePrice });
  };
  const addItem = () => {
    const m = defaultModel(models, 'printer_k80') ?? models.find((x) => x.isActive);
    setItems((list) => [
      ...list,
      m
        ? { modelId: m.id, type: m.type, name: quoteModelName(m), qty: 1, unitPrice: m.salePrice }
        : { modelId: null, type: 'other', name: 'Thiết bị khác', qty: 1, unitPrice: 0 },
    ]);
  };

  const quote: HardwareQuote = { cycle, items };
  return (
    <div className="shop-setup">
      <input type="hidden" name="shopType" value={shopType} />
      <input type="hidden" name="shopScale" value={scale} />
      <input type="hidden" name="preferredPlanId" value={planId} />
      <input type="hidden" name="hardwareQuote" value={JSON.stringify(quote)} />

      <div className="ui-field">
        <span className="ui-field__label">Loại cửa hàng</span>
        <div className="shop-types" role="radiogroup">
          {SHOP_TYPE_KEYS.map((k) => {
            const t = SHOP_TYPES[k];
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={k === shopType}
                className={cx('shop-type', k === shopType && 'shop-type--on')}
                onClick={() => {
                  setShopType(k);
                  apply(k, scale);
                }}
                title={t.examples}
              >
                <span className="shop-type__emoji">{t.emoji}</span>
                <span className="shop-type__label">{t.label}</span>
              </button>
            );
          })}
        </div>
        <span className="ui-field__hint">{SHOP_TYPES[shopType].examples}</span>
      </div>

      <div className="shop-setup__row">
        <div className="ui-field">
          <span className="ui-field__label">Quy mô</span>
          <Segmented
            value={scale}
            onChange={(s) => {
              setScale(s);
              apply(shopType, s);
            }}
            items={SHOP_SCALE_KEYS.map((s) => ({ id: s, label: SHOP_SCALES[s].label }))}
          />
          <span className="ui-field__hint">{SHOP_SCALES[scale].hint}</span>
        </div>
        <Button type="button" variant={edited ? 'primary' : 'secondary'} icon={Sparkles} onClick={() => apply(shopType, scale)}>
          Gợi ý cấu hình
        </Button>
      </div>

      <div className="shop-setup__box">
        <div className="shop-setup__row">
          <label className="ui-field" style={{ flex: 1 }}>
            <span className="ui-field__label">Gói cước</span>
            <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">— Chưa chọn (dùng thử gói mặc định) —</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatVnd(p.priceMonthly)}đ/tháng
                  {p.code === suggested?.planCode ? ' ★ gợi ý' : ''}
                </option>
              ))}
            </Select>
          </label>
          <div className="ui-field">
            <span className="ui-field__label">Đóng theo</span>
            <Segmented value={cycle} onChange={setCycle} items={(['monthly', 'semiannual', 'yearly'] as const).map((c) => ({ id: c, label: CYCLE_SHORT[c] }))} />
          </div>
        </div>

        <span className="ui-field__label">Thiết bị</span>
        {items.length === 0 ? (
          <p className="muted shop-setup__empty">Không mua thiết bị — shop dùng máy tính / máy in sẵn có.</p>
        ) : (
          <table className="shop-quote">
            <thead>
              <tr>
                <th>Mẫu máy</th>
                <th className="num">SL</th>
                <th className="num">Đơn giá</th>
                <th className="num">Thành tiền</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td>
                    <Select value={it.modelId ?? ''} onChange={(e) => pickModel(i, e.target.value)}>
                      {!it.modelId && <option value="">{it.name} — chưa có mẫu máy</option>}
                      {(Object.keys(DEVICE_TYPE) as DeviceType[]).map((type) => {
                        const ofType = models.filter((m) => m.type === type && (m.isActive || m.id === it.modelId));
                        return ofType.length ? (
                          <optgroup key={type} label={DEVICE_TYPE[type]}>
                            {ofType.map((m) => (
                              <option key={m.id} value={m.id}>
                                {quoteModelName(m)} — {formatVnd(m.salePrice)}đ{m.inStock ? ` · kho ${m.inStock}` : ' · hết hàng'}
                              </option>
                            ))}
                          </optgroup>
                        ) : null;
                      })}
                    </Select>
                  </td>
                  <td className="num" style={{ width: 76 }}>
                    <NumberInput value={it.qty} min={1} max={99} onChange={(q) => setItem(i, { qty: Math.min(99, q) })} aria-label="Số lượng" />
                  </td>
                  <td className="num" style={{ width: 130 }}>
                    <MoneyInput value={it.unitPrice} onChange={(v) => setItem(i, { unitPrice: v })} aria-label="Đơn giá" />
                  </td>
                  <td className="num nowrap">{formatVnd(it.qty * it.unitPrice)}đ</td>
                  <td style={{ width: 36 }}>
                    <IconButton icon={Trash2} label="Bỏ thiết bị" size="sm" onClick={() => setItems((l) => l.filter((_, j) => j !== i))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {items.some((it) => !it.modelId) && (
          <Alert tone="warning">
            Danh mục chưa có mẫu máy cho {[...new Set(items.filter((it) => !it.modelId).map((it) => DEVICE_TYPE[it.type].toLowerCase()))].join(', ')} — nhập
            đơn giá tay, hoặc thêm ở <Link href="/admin/devices/models">Thiết bị → Mẫu máy</Link> rồi bấm “Gợi ý cấu hình”.
          </Alert>
        )}
        <div>
          <Button type="button" size="sm" variant="ghost" icon={Plus} onClick={addItem} disabled={items.length >= 30}>
            Thêm thiết bị
          </Button>
        </div>

        <dl className="shop-total">
          <dt>Thiết bị (bán đứt)</dt>
          <dd>{formatVnd(hardware)}đ</dd>
          <dt>Phần mềm {plan ? `${plan.name} · ${CYCLE_SHORT[cycle]}` : '(chưa chọn gói)'}</dt>
          <dd>{formatVnd(planPrice)}đ</dd>
          <dt className="shop-total__sum">Tổng chi phí khởi đầu</dt>
          <dd className="shop-total__sum">{formatVnd(hardware + planPrice)}đ</dd>
        </dl>
      </div>
    </div>
  );
}
