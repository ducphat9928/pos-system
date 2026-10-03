import { useState } from 'react';
import { ImageOff, Package } from 'lucide-react';
import { cx } from '@pos/ui';
import { productImageUrl } from '../../lib/image';
import './products.css';

/** Ảnh nhỏ của sản phẩm; chưa có ảnh (hoặc ảnh chưa tải về từ máy khác) → biểu tượng. */
export function ProductThumb({ image, size = 36, className }: { image: string | null; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const url = productImageUrl(image);
  return (
    <span className={cx('product-thumb', className)} style={{ width: size, height: size }}>
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : broken ? (
        <ImageOff size={size * 0.45} />
      ) : (
        <Package size={size * 0.45} />
      )}
    </span>
  );
}
