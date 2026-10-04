'use client';

import Link from 'next/link';
import { Boxes } from 'lucide-react';

/** Link dạng nút sang danh mục thiết bị & vật tư (icon phải nằm trong client component). */
export function ModelsLink() {
  return (
    <Link href="/admin/devices/models" className="ui-btn ui-btn--secondary">
      <Boxes size={16} />
      Danh mục hàng
    </Link>
  );
}
