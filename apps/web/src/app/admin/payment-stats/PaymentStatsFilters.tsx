'use client';

import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input, RangeSelect, Select, useDebouncedValue } from '@pos/ui';
import { METHODS, RANGES, SORTS, type MethodKey, type PaymentFilterState, type RangeKey, type SortKey } from './options';

/** Bộ lọc ghi vào URL (?range|from&to, method, plan, search, min, sort) để trang server tải lại, giữ được khi F5 / gửi link. */
export function PaymentStatsFilters({ value, plans }: { value: PaymentFilterState; plans: { code: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(value.search);
  const [minText, setMinText] = useState(value.min > 1 ? String(value.min) : '');
  const debounced = useDebouncedValue(text.trim(), 300);
  const debouncedMin = useDebouncedValue(minText.trim(), 400);
  // Chọn "Tuỳ chọn" chỉ mở ô ngày; URL đổi khi bấm Xem
  const [range, setRange] = useState<RangeKey>(value.range);
  const [, startTransition] = useTransition();

  const go = (next: Partial<PaymentFilterState>) => {
    const f = { ...value, search: debounced, ...next };
    const qs = new URLSearchParams();
    if (f.range === 'custom') {
      qs.set('from', f.from);
      qs.set('to', f.to);
    } else if (f.range !== '30d') qs.set('range', f.range);
    if (f.method !== 'vietqr') qs.set('method', f.method);
    if (f.plan) qs.set('plan', f.plan);
    if (f.search) qs.set('search', f.search);
    if (f.min > 1) qs.set('min', String(f.min));
    if (f.sort !== 'count') qs.set('sort', f.sort);
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname));
  };

  useEffect(() => {
    if (debounced !== value.search.trim()) go({ search: debounced });
    // chỉ chạy khi chữ gõ (đã debounce) thay đổi
  }, [debounced]);

  useEffect(() => {
    const n = Math.max(1, Math.floor(Number(debouncedMin)) || 1);
    if (n !== value.min) go({ min: n });
  }, [debouncedMin]);

  return (
    <div className="toolbar" style={{ flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 260px', maxWidth: 360 }}>
        <Input icon={Search} placeholder="Tìm tên, mã shop hoặc SĐT…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <RangeSelect
        value={range}
        options={RANGES}
        customId="custom"
        from={value.from}
        to={value.to}
        onChange={(v) => {
          setRange(v);
          if (v !== 'custom') go({ range: v });
        }}
        onCustom={(from, to) => go({ range: 'custom', from, to })}
      />
      <div style={{ width: 170 }}>
        <Select value={value.method} onChange={(e) => go({ method: e.target.value as MethodKey })} aria-label="Hình thức thanh toán">
          {(Object.keys(METHODS) as MethodKey[]).map((k) => (
            <option key={k} value={k}>
              {METHODS[k]}
            </option>
          ))}
        </Select>
      </div>
      <div style={{ width: 170 }}>
        <Select value={value.plan} onChange={(e) => go({ plan: e.target.value })} aria-label="Gói cước">
          <option value="">Mọi gói</option>
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>
      <div style={{ width: 160 }}>
        <Input
          type="number"
          min={1}
          inputMode="numeric"
          aria-label="Tối thiểu số lượt"
          title="Chỉ hiện shop có ít nhất ngần này lượt"
          placeholder="Tối thiểu số lượt"
          value={minText}
          onChange={(e) => setMinText(e.target.value)}
        />
      </div>
      <div style={{ width: 170 }}>
        <Select value={value.sort} onChange={(e) => go({ sort: e.target.value as SortKey })} aria-label="Sắp xếp">
          {(Object.keys(SORTS) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORTS[k]}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
