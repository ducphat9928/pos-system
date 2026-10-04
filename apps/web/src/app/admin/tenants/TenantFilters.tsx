'use client';

import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input, Select, useDebouncedValue } from '@pos/ui';
import { SHOP_TYPE_KEYS, SHOP_TYPES, type ShopType } from '@pos/shared-types';
import { TENANT_STATUS, type TenantStatus } from '@/lib/types';

/** Bộ lọc ghi vào URL (?status=&type=&search=) để trang server tự tải lại và giữ được khi F5 / gửi link. */
export function TenantFilters({ status, shopType, search }: { status: TenantStatus | ''; shopType: ShopType | ''; search: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(search);
  const debounced = useDebouncedValue(text.trim(), 300);
  const [, startTransition] = useTransition();

  const go = (next: { status?: string; type?: string; search?: string }) => {
    const qs = new URLSearchParams();
    const s = next.status ?? status;
    const t = next.type ?? shopType;
    const q = next.search ?? debounced;
    if (s) qs.set('status', s);
    if (t) qs.set('type', t);
    if (q) qs.set('search', q);
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname));
  };

  useEffect(() => {
    if (debounced !== search.trim()) go({ search: debounced });
    // chỉ chạy khi chữ gõ (đã debounce) thay đổi
  }, [debounced]);

  return (
    <div className="toolbar">
      <div style={{ flex: 1 }}>
        <Input icon={Search} placeholder="Tìm theo tên, mã shop hoặc SĐT…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div style={{ width: 220 }}>
        <Select value={shopType} onChange={(e) => go({ type: e.target.value })} aria-label="Loại hình">
          <option value="">Mọi loại hình</option>
          {SHOP_TYPE_KEYS.map((k) => (
            <option key={k} value={k}>
              {SHOP_TYPES[k].emoji} {SHOP_TYPES[k].label}
            </option>
          ))}
        </Select>
      </div>
      <div style={{ width: 220 }}>
        <Select value={status} onChange={(e) => go({ status: e.target.value })}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(TENANT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
