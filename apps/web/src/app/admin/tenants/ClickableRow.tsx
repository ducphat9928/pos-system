'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';

/** Cả dòng bảng bấm được; ô đầu vẫn có <Link> thật để mở tab mới / dùng bàn phím. */
export function ClickableRow({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      className="is-clickable"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a')) return;
        router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
