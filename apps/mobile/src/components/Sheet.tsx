import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

let openSheets = 0;
const isSheetState = () => !!(history.state as { sheet?: boolean } | null)?.sheet;

/** Tấm trượt từ đáy màn hình (thay Modal của desktop trên điện thoại). Nút Back của Android đóng tấm. */
export function Sheet({
  title,
  onClose,
  footer,
  closable = true,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  closable?: boolean;
  children: ReactNode;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    openSheets++;
    if (!isSheetState()) history.pushState({ sheet: true }, '');
    const onPop = () => onCloseRef.current();
    if (closable) window.addEventListener('popstate', onPop);
    return () => {
      openSheets--;
      window.removeEventListener('popstate', onPop);
      // Đóng bằng nút (không phải Back): bỏ mục lịch sử đã thêm. Hoãn một nhịp vì StrictMode / đổi tấm
      // sẽ gắn lại ngay — chỉ lùi khi thật sự không còn tấm nào mở.
      setTimeout(() => {
        if (openSheets === 0 && isSheetState()) history.back();
      }, 0);
    };
  }, [closable]);

  return (
    <div className="m-sheet-backdrop" onClick={closable ? onClose : undefined}>
      <div className="m-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="m-sheet__head">
          <div className="m-sheet__title">{title}</div>
          {closable && (
            <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Đóng">
              <X size={22} />
            </button>
          )}
        </div>
        <div className="m-sheet__body">{children}</div>
        {footer && <div className="m-sheet__foot">{footer}</div>}
      </div>
    </div>
  );
}
