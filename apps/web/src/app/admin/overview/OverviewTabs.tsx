'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Tabs } from '@pos/ui';

export type OverviewTab = 'expiring' | 'statuses' | 'storage';

/** Tab của trang Tổng quan, ghi vào URL (?tab=) để F5 / gửi link vẫn mở đúng tab. */
export function OverviewTabs({ value, items }: { value: OverviewTab; items: { id: OverviewTab; label: string; count?: number }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  return <Tabs<OverviewTab> value={value} onChange={(t) => router.replace(t === 'expiring' ? pathname : `${pathname}?tab=${t}`, { scroll: false })} items={items} />;
}
