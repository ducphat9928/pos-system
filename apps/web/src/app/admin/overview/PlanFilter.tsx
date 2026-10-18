'use client';

import { useTransition, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Select } from '@pos/ui';

/**
 * Bộ lọc theo gói cho cả trang Tổng quan, ghi vào URL (?plan=) để F5 / gửi link vẫn đúng.
 * Trong lúc tải lại, phần nội dung giữ nguyên nhưng mờ đi (không nháy trắng).
 */
export function PlanFilter({ plans, value, children }: { plans: { code: string; name: string }[]; value: string | null; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = (code: string) => {
    const qs = new URLSearchParams(params);
    if (code) qs.set('plan', code);
    else qs.delete('plan');
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  return (
    <>
      <div className="plan-filter">
        <Select value={value ?? ''} onChange={(e) => go(e.target.value)} aria-label="Lọc theo gói">
          <option value="">Tất cả gói</option>
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="stack" style={{ gap: 20, opacity: pending ? 0.55 : 1, transition: 'opacity 0.15s' }}>
        {children}
      </div>
    </>
  );
}
