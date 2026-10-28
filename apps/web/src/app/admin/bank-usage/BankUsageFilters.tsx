'use client';

import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input, RangeSelect, Segmented, Select, useDebouncedValue } from '@pos/ui';
import { USAGE_GROUPS, USAGE_RANGES, type UsageGroup, type UsageRangeKey } from '@/lib/bank-usage';

export interface UsageFilterState {
  range: UsageRangeKey;
  from: string;
  to: string;
  group: UsageGroup;
  search: string;
  sort: 'uses' | 'amount';
}

/** Bộ lọc ghi vào URL (?range|from&to, group, search, sort) để trang server tải lại, giữ được khi F5 / gửi link. */
export function BankUsageFilters({ value }: { value: UsageFilterState }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(value.search);
  const debounced = useDebouncedValue(text.trim(), 300);
  const [range, setRange] = useState<UsageRangeKey>(value.range);
  const [, startTransition] = useTransition();

  const go = (next: Partial<UsageFilterState>) => {
    const f = { ...value, search: debounced, ...next };
    const qs = new URLSearchParams();
    if (f.range === 'custom') {
      qs.set('from', f.from);
      qs.set('to', f.to);
    } else if (f.range !== '30d') qs.set('range', f.range);
    if (f.group !== 'day') qs.set('group', f.group);
    if (f.search) qs.set('search', f.search);
    if (f.sort !== 'uses') qs.set('sort', f.sort);
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname));
  };

  useEffect(() => {
    if (debounced !== value.search.trim()) go({ search: debounced });
    // chỉ chạy khi chữ gõ (đã debounce) thay đổi
  }, [debounced]);

  return (
    <div className="toolbar" style={{ flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 260px', maxWidth: 360 }}>
        <Input icon={Search} placeholder="Tìm tên, mã shop hoặc SĐT…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <RangeSelect
        value={range}
        options={USAGE_RANGES}
        customId="custom"
        from={value.from}
        to={value.to}
        onChange={(v) => {
          setRange(v);
          if (v !== 'custom') go({ range: v });
        }}
        onCustom={(from, to) => go({ range: 'custom', from, to })}
      />
      <Segmented<UsageGroup> value={value.group} onChange={(group) => go({ group })} items={USAGE_GROUPS} />
      <div style={{ width: 170 }}>
        <Select value={value.sort} onChange={(e) => go({ sort: e.target.value as UsageFilterState['sort'] })} aria-label="Sắp xếp">
          <option value="uses">Nhiều lượt nhất</option>
          <option value="amount">Nhiều tiền nhất</option>
        </Select>
      </div>
    </div>
  );
}
