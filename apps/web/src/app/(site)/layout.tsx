import type { Metadata } from 'next';
import type { ReactNode } from 'react';
// Be Vietnam Pro: font thiết kế cho tiếng Việt — dấu cân đối, dễ đọc. Chỉ dùng cho trang giới thiệu.
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/be-vietnam-pro/800.css';
import { BRAND } from '@pos/shared-types';
import './site.css';
import { getSupport } from '@/lib/support';
import { SiteFooter } from './_components/SiteFooter';
import { SiteHeader } from './_components/SiteHeader';

export const metadata: Metadata = {
  title: { default: `${BRAND.name} — phần mềm bán hàng cho tiệm nhỏ: VietQR tự động, in bill, mất mạng vẫn bán`, template: `%s · ${BRAND.name}` },
  description: 'Phần mềm bán hàng cho shop linh kiện, điện thoại, tạp hoá, F&B, spa. Không phí khởi tạo, đóng theo tháng, VietQR tự gạch nợ, bán trên máy tính / điện thoại / máy POS.',
  // Trang giới thiệu cho Google đọc (phần quản trị trong layout gốc vẫn noindex)
  robots: { index: true, follow: true },
};

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const support = await getSupport();
  return (
    <div className="site">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter support={support} />
    </div>
  );
}
