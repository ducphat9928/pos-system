'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Select } from '@pos/ui';
import type { InvoiceStatus } from '@/lib/types';

export function StatusFilter({ value }: { value: InvoiceStatus | '' }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div style={{ width: 220 }}>
      <Select value={value} onChange={(e) => router.replace(e.target.value ? `${pathname}?status=${e.target.value}` : pathname)} aria-label="Trạng thái">
        <option value="">Mọi trạng thái</option>
        <option value="open">Chờ thanh toán</option>
        <option value="paid">Đã thanh toán</option>
        <option value="void">Đã huỷ</option>
      </Select>
    </div>
  );
}
