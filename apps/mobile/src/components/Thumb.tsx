import { useState } from 'react';
import { Package, Sparkles } from 'lucide-react';
import { imageSrc, useImagesVersion } from '../imageStore';

const NAME_RE = /^[0-9a-f]{64}\.webp$/;

/** Ảnh sản phẩm (Cache Storage — qua service worker hoặc blob URL, src/imageStore.ts); chưa có ảnh → biểu tượng. */
export function Thumb({ image, service, size = 44 }: { image: string | null; service?: boolean; size?: number }) {
  useImagesVersion();
  const [broken, setBroken] = useState(false);
  const src = image && NAME_RE.test(image) && !broken ? imageSrc(image) : null;
  const Icon = service ? Sparkles : Package;
  return (
    // Lưới bán hàng đặt --tile-thumb theo bề rộng màn hình (mobile.css); nơi khác dùng size
    <span className="m-thumb" style={{ width: `var(--tile-thumb, ${size}px)`, height: `var(--tile-thumb, ${size}px)` }}>
      {src ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : <Icon size="45%" />}
    </span>
  );
}
