'use client';

import { Store } from 'lucide-react';

export function StoreLogo({ size = 48 }: { size?: number }) {
  return (
    <div className="sidebar__logo" style={{ width: size, height: size }}>
      <Store size={Math.round(size * 0.55)} />
    </div>
  );
}
