'use client';

import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton, Input } from '@pos/ui';

const shift = (m: string, by: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};

/** Chọn tháng (?month=YYYY-MM) — mũi tên lùi / tới, hoặc chọn trực tiếp. */
export function MonthPicker({ month, path }: { month: string; path: string }) {
  const router = useRouter();
  const go = (m: string) => router.replace(`${path}?month=${m}`);
  return (
    <div className="row" style={{ gap: 6 }}>
      <IconButton icon={ChevronLeft} label="Tháng trước" variant="ghost" onClick={() => go(shift(month, -1))} />
      <div style={{ width: 170 }}>
        <Input type="month" value={month} onChange={(e) => e.target.value && go(e.target.value)} aria-label="Tháng" />
      </div>
      <IconButton icon={ChevronRight} label="Tháng sau" variant="ghost" onClick={() => go(shift(month, 1))} />
    </div>
  );
}
