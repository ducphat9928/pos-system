'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RangeSelect } from '@pos/ui';

export type RangeKey = 'today' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';

const OPTIONS: { id: RangeKey; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày qua' },
  { id: '30d', label: '30 ngày qua' },
  { id: 'month', label: 'Tháng này' },
  { id: 'lastMonth', label: 'Tháng trước' },
  { id: 'custom', label: 'Tuỳ chọn…' },
];

/** Chọn khoảng xem doanh thu: mốc nhanh hoặc "Tuỳ chọn" (hiện ô từ ngày – đến ngày, tối đa 1 năm). */
export function RangePicker({ value, from, to }: { value: RangeKey; from: string; to: string }) {
  const router = useRouter();
  // Chọn "Tuỳ chọn" chỉ mở ô ngày; URL đổi khi bấm Xem
  const [selected, setSelected] = useState<RangeKey>(value);
  return (
    <RangeSelect
      value={selected}
      options={OPTIONS}
      customId="custom"
      from={from}
      to={to}
      onChange={(v) => {
        setSelected(v);
        if (v !== 'custom') router.replace(`/portal/reports?range=${v}`);
      }}
      onCustom={(f, t) => router.replace(`/portal/reports?from=${f}&to=${t}`)}
    />
  );
}
