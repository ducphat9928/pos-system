'use client';

import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input, Tabs, useDebouncedValue } from '@pos/ui';
import { INCIDENT_STATUS, type IncidentStatus } from '@pos/shared-types';

/** Tab trạng thái + ô tìm, ghi vào URL (?status=&search=) để trang server tải lại. */
export function IncidentFilters({ status, search, counts }: { status: IncidentStatus | ''; search: string; counts: Partial<Record<IncidentStatus, number>> }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(search);
  const debounced = useDebouncedValue(text.trim(), 300);
  const [, startTransition] = useTransition();
  const total = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);

  const go = (next: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    const s = next.status ?? status;
    const q = next.search ?? debounced;
    if (s) qs.set('status', s);
    if (q) qs.set('search', q);
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname));
  };

  useEffect(() => {
    if (debounced !== search.trim()) go({ search: debounced });
    // chỉ chạy khi chữ gõ (đã debounce) thay đổi
  }, [debounced]);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <Tabs<IncidentStatus | 'all'>
        value={status || 'all'}
        onChange={(s) => go({ status: s === 'all' ? '' : s })}
        items={[
          { id: 'all', label: 'Tất cả', count: total },
          ...(Object.keys(INCIDENT_STATUS) as IncidentStatus[]).map((k) => ({ id: k, label: INCIDENT_STATUS[k].label, count: counts[k] ?? 0 })),
        ]}
      />
      <div style={{ maxWidth: 420 }}>
        <Input icon={Search} placeholder="Tìm mã sự cố, cửa hàng, SĐT, nội dung…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
    </div>
  );
}
