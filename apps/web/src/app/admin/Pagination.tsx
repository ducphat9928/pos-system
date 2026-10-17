'use client';

import { useEffect, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx, IconButton, Select } from '@pos/ui';
import { PAGE_SIZE_COOKIE, PAGE_SIZES } from '@/lib/page-size';

/** Ghi số dòng mỗi trang vào cookie — server đọc lại ở mọi danh sách (xem lib/paging.ts). */
export function savePageSize(size: number) {
  document.cookie = `${PAGE_SIZE_COOKIE}=${size}; path=/admin; max-age=31536000; samesite=lax`;
}

/** Số trang cần hiện: luôn có trang đầu, cuối và 2 trang quanh trang hiện tại; chỗ bị lược là '…'. */
function pageList(page: number, pages: number): (number | '…')[] {
  const out: (number | '…')[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== '…') out.push('…');
  }
  return out;
}

interface PagerProps {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

/** Thanh phân trang: "21–40 / 135" · chọn số dòng · nút trang. */
export function Pager({ page, size, total, onPage, onSize }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total === 0) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  return (
    <div className="pager">
      <span className="pager__info muted">
        {from.toLocaleString('vi-VN')}–{to.toLocaleString('vi-VN')} / {total.toLocaleString('vi-VN')}
      </span>
      <div className="pager__size">
        <Select value={size} onChange={(e) => onSize(Number(e.target.value))} aria-label="Số dòng mỗi trang">
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n} / trang
            </option>
          ))}
        </Select>
      </div>
      {pages > 1 && (
        <nav className="pager__pages" aria-label="Phân trang">
          <IconButton icon={ChevronLeft} label="Trang trước" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} />
          {pageList(page, pages).map((p, i) =>
            p === '…' ? (
              <span key={`gap${i}`} className="pager__gap">
                …
              </span>
            ) : (
              <button key={p} type="button" className={cx('pager__page', p === page && 'pager__page--active')} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)}>
                {p}
              </button>
            ),
          )}
          <IconButton icon={ChevronRight} label="Trang sau" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} />
        </nav>
      )}
    </div>
  );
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
      onPage={go}
      onSize={(n) => {
        savePageSize(n);
        go(1);
      }}
    />
  );
}
