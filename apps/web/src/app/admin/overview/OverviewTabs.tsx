'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Tabs } from '@pos/ui';

export type OverviewTab = 'expiring' | 'storage';

/** Tab của trang Tổng quan, ghi vào URL (?tab=) để F5 / gửi link vẫn mở đúng tab; giữ nguyên bộ lọc gói (?plan=). */
export function OverviewTabs({ value, items }: { value: OverviewTab; items: { id: OverviewTab; label: string; count?: number }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (t: OverviewTab) => {
    const qs = new URLSearchParams(params);
    if (t === 'expiring') qs.delete('tab');
    else qs.set('tab', t);
    router.replace(qs.size ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return <Tabs<OverviewTab> value={value} onChange={go} items={items} />;
}
