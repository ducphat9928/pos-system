import { useState } from 'react';
import { Package, Sparkles } from 'lucide-react';

const NAME_RE = /^[0-9a-f]{64}\.webp$/;

/** Ảnh sản phẩm: service worker trả từ Cache Storage (src/worker/product-images.ts); chưa có ảnh → biểu tượng. */
export function Thumb({ image, service, size = 44 }: { image: string | null; service?: boolean; size?: number }) {
  const [broken, setBroken] = useState(false);
  const ok = image && NAME_RE.test(image) && !broken;
  const Icon = service ? Sparkles : Package;
  return (
    <span className="m-thumb" style={{ width: size, height: size }}>
      {ok ? <img src={`${import.meta.env.BASE_URL}img/${image}`} alt="" loading="lazy" onError={() => setBroken(true)} /> : <Icon size={size * 0.45} />}
    </span>
  );
}
