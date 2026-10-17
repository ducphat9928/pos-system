import { useEffect, useMemo, useState } from 'react';

export const PAGE_SIZES = [20, 50, 100] as const;
const DEFAULT_SIZE = 50;
const SIZE_KEY = 'pos.pageSize';

function readSize(): number {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_SIZE;
  } catch {
    return DEFAULT_SIZE;
  }
}

/**
 * Phân trang danh sách đã tải sẵn ở máy. `resetKey` đổi (vd đổi từ khoá / bộ lọc) thì về trang 1;
 * tải lại sau khi sửa thì giữ trang, chỉ lùi về trang cuối nếu danh sách ngắn đi.
 * Số dòng mỗi trang nhớ trong localStorage, dùng chung mọi danh sách.
 */
export function usePagination<T>(items: readonly T[], resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const [size, setSizeState] = useState(readSize);
  const pages = Math.max(1, Math.ceil(items.length / size));

  useEffect(() => setPage(1), [resetKey]);
  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);

  const current = Math.min(page, pages);
  const pageItems = useMemo(() => items.slice((current - 1) * size, current * size), [items, current, size]);

  const setSize = (n: number) => {
    setSizeState(n);
    setPage(1);
    try {
      localStorage.setItem(SIZE_KEY, String(n));
    } catch {
      /* không lưu được thì thôi */
    }
  };

  return {
    pageItems,
    pagerProps: { page: current, size, total: items.length, sizes: PAGE_SIZES, onPage: setPage, onSize: setSize },
  };
}
