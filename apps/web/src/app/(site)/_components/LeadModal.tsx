'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { LEAD_PREFILL_EVENT, LeadForm, type LeadPrefill } from './LeadForm';

/**
 * Hộp đăng ký dùng chung cả trang giới thiệu: mọi nút "Dùng thử" / "Nhận báo giá" (link #lien-he) mở hộp này
 * ngay tại chỗ thay vì cuộn xuống cuối trang. "Nhận báo giá" ở Gợi ý cấu hình gửi kèm loại cửa hàng / thiết bị.
 */
export function LeadModal({ support }: { support: { phone: string | null; zalo: string | null } }) {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<LeadPrefill>({});
  // Đổi key → form mới (xoá chữ cũ, nhận dữ liệu điền sẵn mới)
  const [key, setKey] = useState(0);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href="#lien-he"]');
      // Link trong chính khối đăng ký cuối trang / trong hộp thì để yên
      if (!a || a.closest('#lien-he, .lead-modal')) return;
      e.preventDefault();
      setPrefill({});
      setKey((k) => k + 1);
      setOpen(true);
    };
    const onPrefill = (e: Event) => {
      setPrefill((e as CustomEvent<LeadPrefill>).detail);
      setKey((k) => k + 1);
      setOpen(true);
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener(LEAD_PREFILL_EVENT, onPrefill);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener(LEAD_PREFILL_EVENT, onPrefill);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // khoá cuộn trang phía sau
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  const quote = prefill.need === 'quote';
  return (
    <div className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="lead-modal-title" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="lead-modal__box">
        <div className="lead-modal__head">
          <div>
            <h2 id="lead-modal-title">{quote ? 'Nhận báo giá thiết bị' : 'Dùng thử 7 ngày miễn phí'}</h2>
            <p>Để lại số điện thoại — chúng tôi gọi lại {quote ? 'báo giá' : 'gửi mã kích hoạt'} trong giờ làm việc.</p>
          </div>
          <button type="button" className="lead-modal__close" aria-label="Đóng" onClick={() => setOpen(false)}>
            <X size={22} />
          </button>
        </div>
        <LeadForm key={key} support={support} initial={prefill} />
      </div>
    </div>
  );
}
