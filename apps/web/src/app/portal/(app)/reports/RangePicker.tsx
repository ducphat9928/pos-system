'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Segmented } from '@pos/ui';

export type RangeKey = 'today' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';

/** Chọn khoảng xem doanh thu: các mốc nhanh hoặc tự chọn từ ngày – đến ngày (tối đa 1 năm). */
export function RangePicker({ value, from, to }: { value: RangeKey; from: string; to: string }) {
  const router = useRouter();
  const [custom, setCustom] = useState(value === 'custom');
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);

  return (
    <div className="report-range">
      <Segmented
        value={custom ? 'custom' : value}
        onChange={(v) => {
          if (v === 'custom') return setCustom(true);
          setCustom(false);
          router.replace(`/portal/reports?range=${v}`);
        }}
        items={[
          { id: 'today', label: 'Hôm nay' },
          { id: '7d', label: '7 ngày' },
          { id: '30d', label: '30 ngày' },
          { id: 'month', label: 'Tháng này' },
          { id: 'lastMonth', label: 'Tháng trước' },
          { id: 'custom', label: 'Tuỳ chọn' },
        ]}
      />
      {custom && (
        <form
          className="report-range__custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (f && t) router.replace(`/portal/reports?from=${f}&to=${t}`);
          }}
        >
          <Input type="date" aria-label="Từ ngày" value={f} max={t || undefined} onChange={(e) => setF(e.target.value)} />
          <span className="muted">→</span>
          <Input type="date" aria-label="Đến ngày" value={t} min={f || undefined} onChange={(e) => setT(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!f || !t || f > t}>
            Xem
          </Button>
        </form>
      )}
    </div>
  );
}
