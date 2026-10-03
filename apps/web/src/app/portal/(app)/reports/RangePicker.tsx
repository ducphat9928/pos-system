'use client';

import { useRouter } from 'next/navigation';
import { Segmented } from '@pos/ui';

export type RangeKey = 'today' | '7d' | '30d' | 'month';

export function RangePicker({ value }: { value: RangeKey }) {
  const router = useRouter();
  return (
    <Segmented
      value={value}
      onChange={(v) => router.replace(`/portal/reports?range=${v}`)}
      items={[
        { id: 'today', label: 'Hôm nay' },
        { id: '7d', label: '7 ngày' },
        { id: '30d', label: '30 ngày' },
        { id: 'month', label: 'Tháng này' },
      ]}
    />
  );
}
