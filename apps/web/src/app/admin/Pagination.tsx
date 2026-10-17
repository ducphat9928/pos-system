'use client';

import { useEffect, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Pager } from '@pos/ui';
import { PAGE_SIZE_COOKIE, PAGE_SIZES } from '@/lib/page-size';

/** Ghi số dòng mỗi trang vào cookie — server đọc lại ở mọi danh sách (xem lib/paging.ts). */
export function savePageSize(size: number) {
  document.cookie = `${PAGE_SIZE_COOKIE}=${size}; path=/admin; max-age=31536000; samesite=lax`;
}

/** Phân trang cho danh sách tải ở server: trang ghi vào URL (?page=), giữ nguyên các bộ lọc khác. */
export function Pagination({ page, size, total }: { page: number; size: number; total: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  const pages = Math.max(1, Math.ceil(total / size));

  const go = (p: number) => {
    const qs = new URLSearchParams(params);
    if (p > 1) qs.set('page', String(p));
    else qs.delete('page');
    const url = qs.size ? `${pathname}?${qs}` : pathname;
    startTransition(() => (url === `${pathname}${params.size ? `?${params}` : ''}` ? router.refresh() : router.replace(url)));
  };

  // Lọc lại / xoá bớt làm trang hiện tại vượt quá số trang → về trang cuối
  useEffect(() => {
    if (total > 0 && page > pages) go(pages);
  }, [total, page, pages]);

  return (
    <Pager
      page={page}
      size={size}
      total={total}
      sizes={PAGE_SIZES}
      onPage={go}
      onSize={(n) => {
        savePageSize(n);
        go(1);
      }}
    />
  );
}
