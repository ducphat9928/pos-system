'use client';

import { useTransition, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { cx } from '@pos/ui/utils';

/**
 * Bộ lọc theo gói cho cả trang Tổng quan, ghi vào URL (?plan=) để F5 / gửi link vẫn đúng.
 * Trong lúc tải lại, phần nội dung giữ nguyên nhưng mờ đi (không nháy trắng).
 */
export function PlanFilter({ plans, value, colors, children }: { plans: { code: string; name: string }[]; value: string | null; colors: string[]; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = (code: string | null) => {
    const qs = new URLSearchParams(params);
    if (code) qs.set('plan', code);
    else qs.delete('plan');
    startTransition(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  return (
    <>
      <div className="plan-filter" role="group" aria-label="Lọc theo gói">
        <button type="button" className={cx('plan-filter__chip', !value && 'plan-filter__chip--on')} aria-pressed={!value} onClick={() => go(null)}>
          Tất cả gói
        </button>
        {plans.map((p, i) => (
          <button
            key={p.code}
            type="button"
            className={cx('plan-filter__chip', value === p.code && 'plan-filter__chip--on')}
            aria-pressed={value === p.code}
            onClick={() => go(p.code)}
          >
            <span className="plan-filter__dot" style={{ background: colors[i] }} />
            {p.name}
          </button>
        ))}
      </div>
      <div className="stack" style={{ gap: 20, opacity: pending ? 0.55 : 1, transition: 'opacity 0.15s' }}>
        {children}
      </div>
    </>
  );
}
