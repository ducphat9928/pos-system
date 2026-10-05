'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, MessageCircle, Phone, RotateCcw } from 'lucide-react';

interface Support {
  phone: string | null;
  zalo: string | null;
  hours: string | null;
}

/**
 * Trang lỗi chung (error.tsx): báo lỗi + hotline / Zalo lấy từ Admin → Hồ sơ nhà cung cấp.
 * reportHref: có thì hiện nút gửi báo cáo sự cố (cổng chủ shop), kèm mã lỗi để kỹ thuật tra log.
 */
export function SupportErrorView({ error, reset, reportHref }: { error: Error & { digest?: string }; reset: () => void; reportHref?: string }) {
  const [s, setS] = useState<Support | null>(null);
  useEffect(() => {
    console.error(error);
    void fetch('/api/support')
      .then((r) => r.json() as Promise<Support>)
      .then(setS)
      .catch(() => undefined);
  }, [error]);
  const ref = error.digest ? `Mã lỗi ${error.digest}` : null;

  return (
    <div className="support-error">
      <AlertTriangle size={40} />
      <h2>Có lỗi xảy ra</h2>
      <p>Trang chưa tải được. Thử lại sau vài giây — nếu vẫn lỗi, liên hệ hỗ trợ{ref ? ` và đọc ${ref.toLowerCase()}` : ''}.</p>
      {ref && <code>{ref}</code>}
      <div className="support-error__actions">
        <button type="button" className="ui-btn ui-btn--primary" onClick={reset}>
          <RotateCcw size={16} /> Thử lại
        </button>
        {reportHref && (
          <Link className="ui-btn ui-btn--secondary" href={`${reportHref}${ref ? `?error=${encodeURIComponent(ref)}` : ''}`}>
            Gửi báo cáo sự cố
          </Link>
        )}
      </div>
      {(s?.phone || s?.zalo) && (
        <div className="support-error__contact">
          {s.phone && (
            <a href={`tel:${s.phone.replace(/\s/g, '')}`}>
              <Phone size={16} /> {s.phone}
            </a>
          )}
          {s.zalo && (
            <a href={s.zalo} target="_blank" rel="noreferrer">
              <MessageCircle size={16} /> Nhắn Zalo hỗ trợ
            </a>
          )}
          {s.hours && <span>Hỗ trợ {s.hours}</span>}
        </div>
      )}
    </div>
  );
}
