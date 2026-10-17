import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

/**
 * Màn con toàn màn hình (mở từ tab Thêm) — chứa trang quản lý dùng lại của desktop (khách hàng, thu chi, voucher…).
 * Nút Back của Android / trình duyệt đóng màn này thay vì thoát app.
 */
export function SubPage({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    history.pushState({ subpage: true }, '');
    const onPop = () => onCloseRef.current();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // Đóng bằng nút (không phải Back): bỏ mục lịch sử đã thêm
      if ((history.state as { subpage?: boolean } | null)?.subpage) history.back();
    };
  }, []);

  return (
    <div className="m-subpage">
      <header className="m-subpage__head">
        <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Quay lại">
          <ArrowLeft size={22} />
        </button>
        <div className="m-subpage__title">{title}</div>
      </header>
      <div className="m-subpage__body">{children}</div>
    </div>
  );
}
