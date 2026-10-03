'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Segmented } from '@pos/ui';
import type { InvoiceStatus } from '@/lib/types';

export function StatusFilter({ value }: { value: InvoiceStatus | '' }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div style={{ width: 420 }}>
      <Segmented
        value={value || 'all'}
        onChange={(v) => router.replace(v === 'all' ? pathname : `${pathname}?status=${v}`)}
        items={[
          { id: 'all', label: 'Tất cả' },
          { id: 'open', label: 'Chờ thanh toán' },
          { id: 'paid', label: 'Đã thanh toán' },
          { id: 'void', label: 'Đã huỷ' },
        ]}
      />
    </div>
  );
}
