'use client';

import { useEffect, useState, useTransition } from 'react';
import { usePathname } from 'next/navigation';
import { CheckCircle2, Send } from 'lucide-react';
import { SHOP_TYPE_KEYS, SHOP_TYPES } from '@pos/shared-types';
import { cleanDigits } from '@pos/ui';
import { submitLead, type LeadInput } from '../actions';

/** Sự kiện điền sẵn form từ nơi khác (vd "Nhận báo giá" ở Gợi ý cấu hình). */
export const LEAD_PREFILL_EVENT = 'lead-prefill';
export type LeadPrefill = Partial<Pick<LeadInput, 'need' | 'shopType' | 'message'>>;

const NEEDS: { id: LeadInput['need']; label: string }[] = [
  { id: 'trial', label: 'Dùng thử 7 ngày' },
  { id: 'quote', label: 'Báo giá thiết bị' },
  { id: 'consult', label: 'Cần tư vấn' },
];

const EMPTY: LeadInput = { name: '', phone: '', shopName: '', address: '', shopType: '', need: 'trial', message: '', source: '', website: '' };

/** Form đăng ký dùng thử / nhận báo giá — gửi về trang "Khách đăng ký" của Admin. */
export function LeadForm({ support, initial }: { support: { phone: string | null; zalo: string | null }; initial?: LeadPrefill }) {
  const pathname = usePathname();
  const [v, setV] = useState<LeadInput>({ ...EMPTY, ...initial });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const set = (patch: Partial<LeadInput>) => {
    setV((x) => ({ ...x, ...patch }));
    // Sửa ô nào thì ẩn lỗi ô đó
    setFields((f) => (Object.keys(patch).some((k) => f[k]) ? Object.fromEntries(Object.entries(f).filter(([k]) => !(k in patch))) : f));
  };

  useEffect(() => {
    const on = (e: Event) => {
      setDone(false);
      set((e as CustomEvent<LeadPrefill>).detail);
    };
    window.addEventListener(LEAD_PREFILL_EVENT, on);
    return () => window.removeEventListener(LEAD_PREFILL_EVENT, on);
  }, []);

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    start(async () => {
      setError(null);
      // Kiểm trước như backend (leads.ts): họ tên ≥ 2 ký tự, SĐT Việt Nam 10–11 số
      const phone = v.phone.replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0');
      const local: Record<string, string> = {};
      if (v.name.trim().length < 2) local['name'] = 'Nhập họ tên';
      if (!v.phone.trim()) local['phone'] = 'Nhập số điện thoại / Zalo';
      else if (!/^0\d{9,10}$/.test(phone)) local['phone'] = 'Số điện thoại chưa đúng (10–11 số)';
      setFields(local);
      if (Object.keys(local).length) return;
      const r = await submitLead({ ...v, source: pathname });
      if (!r.ok) {
        setError(r.error);
        setFields(r.fields ?? {});
        return;
      }
      setDone(true);
      setV(EMPTY);
    });
  };

  if (done) {
    return (
      <div className="lead-form lead-form--done">
        <CheckCircle2 size={40} />
        <h3>Đã nhận thông tin!</h3>
        <p>Chúng tôi sẽ gọi lại trong giờ làm việc (thường trong 30 phút) để gửi mã dùng thử / báo giá cho bạn.</p>
        <button type="button" className="site-btn site-btn--outline" onClick={() => setDone(false)}>
          Gửi thêm yêu cầu
        </button>
      </div>
    );
  }

  return (
    <form className="lead-form" onSubmit={submit} noValidate>
      <div className="lead-form__needs" role="radiogroup" aria-label="Nhu cầu">
        {NEEDS.map((n) => (
          <button key={n.id} type="button" role="radio" aria-checked={v.need === n.id} className={v.need === n.id ? 'is-on' : undefined} onClick={() => set({ need: n.id })}>
            {n.label}
          </button>
        ))}
      </div>
      <div className="lead-form__grid">
        <label>
          <span>Họ tên *</span>
          <input value={v.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" required aria-invalid={!!fields['name']} />
          {fields['name'] && <em>{fields['name']}</em>}
        </label>
        <label>
          <span>Số điện thoại / Zalo *</span>
          <input value={v.phone} onChange={(e) => set({ phone: cleanDigits(e.target.value, true) })} type="tel" inputMode="tel" autoComplete="tel" maxLength={15} required aria-invalid={!!fields['phone']} />
          {fields['phone'] && <em>{fields['phone']}</em>}
        </label>
        <label>
          <span>Tên cửa hàng</span>
          <input value={v.shopName} onChange={(e) => set({ shopName: e.target.value })} autoComplete="organization" />
        </label>
        <label>
          <span>Loại cửa hàng</span>
          <select value={v.shopType} onChange={(e) => set({ shopType: e.target.value })}>
            <option value="">— Chọn —</option>
            {SHOP_TYPE_KEYS.map((k) => (
              <option key={k} value={k}>
                {SHOP_TYPES[k].label}
              </option>
            ))}
          </select>
        </label>
        <label className="lead-form__full">
          <span>Địa chỉ</span>
          <input value={v.address} onChange={(e) => set({ address: e.target.value })} autoComplete="street-address" placeholder="Số nhà, đường, quận / huyện, tỉnh" />
        </label>
        <label className="lead-form__full">
          <span>Ghi chú</span>
          <textarea rows={2} value={v.message} onChange={(e) => set({ message: e.target.value })} placeholder="Đang dùng phần mềm gì, cần máy in / máy POS…" />
        </label>
        {/* Ô bẫy chống bot — ẩn với người dùng */}
        <label className="lead-form__trap" aria-hidden="true">
          Website
          <input tabIndex={-1} autoComplete="off" value={v.website} onChange={(e) => set({ website: e.target.value })} />
        </label>
      </div>
      {error && (
        <p className="lead-form__error">
          {error}
          {support.phone && (
            <>
              {' '}— hoặc gọi ngay <a href={`tel:${support.phone.replace(/\s/g, '')}`}>{support.phone}</a>
            </>
          )}
          {!support.phone && support.zalo && (
            <>
              {' '}— hoặc <a href={support.zalo} target="_blank" rel="noreferrer">nhắn Zalo</a>
            </>
          )}
        </p>
      )}
      <button type="submit" className="site-btn site-btn--primary site-btn--lg site-btn--block" disabled={pending}>
        <Send size={18} /> {pending ? 'Đang gửi…' : v.need === 'quote' ? 'Nhận báo giá' : v.need === 'consult' ? 'Gửi yêu cầu tư vấn' : 'Đăng ký dùng thử'}
      </button>
      <p className="lead-form__privacy">Thông tin chỉ dùng để liên hệ tư vấn, không chia sẻ cho bên khác.</p>
    </form>
  );
}
