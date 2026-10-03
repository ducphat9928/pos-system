'use client';

import { useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { RotateCw } from 'lucide-react';
import { Button, Segmented, useToast } from '@pos/ui';
import { retryNotification } from '../../actions';

type Status = 'queued' | 'sent' | 'failed' | 'skipped';

export function NotificationFilter({ value }: { value: Status | '' }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div style={{ width: 440 }}>
      <Segmented
        value={value || 'all'}
        onChange={(v) => router.replace(v === 'all' ? pathname : `${pathname}?status=${v}`)}
        items={[
          { id: 'all', label: 'Tất cả' },
          { id: 'queued', label: 'Chờ gửi' },
          { id: 'sent', label: 'Đã gửi' },
          { id: 'failed', label: 'Lỗi' },
          { id: 'skipped', label: 'Bỏ qua' },
        ]}
      />
    </div>
  );
}

export function RetryButton({ id }: { id: string }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={RotateCw}
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await retryNotification(id);
          if (r.ok) toast.success('Đã đưa vào hàng đợi gửi lại');
          else toast.error('Không gửi lại được', r.error);
        })
      }
    >
      Gửi lại
    </Button>
  );
}
