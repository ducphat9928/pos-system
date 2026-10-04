import { useId } from 'react';
import { cx } from './cx';

/**
 * Logo Mở Hàng: mái hiên sọc (tiệm mở cửa) + đồng xu lỗ vuông (tài lộc) + ngôi sao (đắt hàng).
 * Bản vẽ tĩnh giống hệt ở apps/desktop/build/icon.svg và apps/mobile/public/icon*.svg — sửa thì sửa cả ba.
 */
export function BrandMark({ size = 36, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={cx('ui-brand-mark', className)} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F4632A" />
          <stop offset="1" stopColor="#D7232F" />
        </linearGradient>
        <clipPath id={`${id}aw`}>
          <path d="M9 12H39V18A5 5 0 0 1 29 18A5 5 0 0 1 19 18A5 5 0 0 1 9 18Z" />
        </clipPath>
      </defs>
      <rect width="48" height="48" rx="12" fill={`url(#${id}bg)`} />
      <rect x="7" y="8.5" width="34" height="3.5" rx="1.75" fill="#fff" />
      <g clipPath={`url(#${id}aw)`}>
        <rect x="9" y="12" width="30" height="12" fill="#fff" />
        <path d="M14 12h5v12h-5zM24 12h5v12h-5zM34 12h5v12h-5z" fill="#FFD6C7" />
      </g>
      <circle cx="24" cy="32.5" r="7.5" fill="#FFC83D" />
      <circle cx="24" cy="32.5" r="5.6" fill="none" stroke="#E79A12" strokeWidth="1.2" />
      <rect x="21.6" y="30.1" width="4.8" height="4.8" rx="0.8" fill="#D7232F" />
      <path d="M37 26.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="#FFE7A0" />
    </svg>
  );
}

/** Logo đầy đủ: biểu tượng + chữ "Mở Hàng". tone="dark" cho nền tối (chữ trắng). */
export function BrandLogo({ size = 36, tone = 'light', className }: { size?: number; tone?: 'light' | 'dark'; className?: string }) {
  return (
    <span className={cx('ui-brand', tone === 'dark' && 'ui-brand--dark', className)} style={{ fontSize: Math.round(size * 0.55) }}>
      <BrandMark size={size} />
      <span className="ui-brand__name">
        Mở <b>Hàng</b>
      </span>
    </span>
  );
}

