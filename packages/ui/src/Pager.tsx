import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './Button';
import { cx } from './cx';
import { Select } from './Input';

/** Số trang cần hiện: luôn có trang đầu, cuối và 2 trang quanh trang hiện tại; chỗ bị lược là '…'. */
function pageList(page: number, pages: number): (number | '…')[] {
  const out: (number | '…')[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== '…') out.push('…');
  }
  return out;
}

export interface PagerProps {
  page: number;
  size: number;
  total: number;
  /** Các lựa chọn số dòng mỗi trang. */
  sizes: readonly number[];
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

/** Thanh phân trang: "21–40 / 135" · chọn số dòng · nút trang. */
export function Pager({ page, size, total, sizes, onPage, onSize }: PagerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const pages = Math.max(1, Math.ceil(total / size));
  if (total === 0) return null;
  // Sang trang khác khi đang cuộn ở cuối bảng → kéo về đầu bảng (phần tử ngay trước thanh phân trang)
  const go = (p: number) => {
    onPage(p);
    const list = ref.current?.previousElementSibling;
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' });
  };
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  return (
    <div ref={ref} className="pager">
      <span className="pager__info muted">
        {from.toLocaleString('vi-VN')}–{to.toLocaleString('vi-VN')} / {total.toLocaleString('vi-VN')}
      </span>
      <div className="pager__size">
        <Select value={size} onChange={(e) => onSize(Number(e.target.value))} aria-label="Số dòng mỗi trang">
          {sizes.map((n) => (
            <option key={n} value={n}>
              {n} / trang
            </option>
          ))}
        </Select>
      </div>
      {pages > 1 && (
        <nav className="pager__pages" aria-label="Phân trang">
          <IconButton icon={ChevronLeft} label="Trang trước" size="sm" disabled={page <= 1} onClick={() => go(page - 1)} />
          {pageList(page, pages).map((p, i) =>
            p === '…' ? (
              <span key={`gap${i}`} className="pager__gap">
                …
              </span>
            ) : (
              <button key={p} type="button" className={cx('pager__page', p === page && 'pager__page--active')} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)}>
                {p}
              </button>
            ),
          )}
          <IconButton icon={ChevronRight} label="Trang sau" size="sm" disabled={page >= pages} onClick={() => go(page + 1)} />
        </nav>
      )}
    </div>
  );
}
