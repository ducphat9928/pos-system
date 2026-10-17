import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';

/** Nút quay về trang danh sách, đặt trên tiêu đề trang chi tiết. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="back-link">
      <span className="back-link__icon">
        <ChevronLeft size={16} strokeWidth={2.25} />
      </span>
      {children}
    </Link>
  );
}
