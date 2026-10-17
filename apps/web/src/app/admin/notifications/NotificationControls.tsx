'use client';

import { useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { RotateCw } from 'lucide-react';
import { Button, Select, useToast } from '@pos/ui';
import { retryNotification } from '../../actions';

type Status = 'queued' | 'sent' | 'failed' | 'skipped';

export function NotificationFilter({ value }: { value: Status | '' }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div style={{ width: 220 }}>
      <Select value={value} onChange={(e) => router.replace(e.target.value ? `${pathname}?status=${e.target.value}` : pathname)} aria-label="Trạng thái">
        <option value="">Mọi trạng thái</option>
        <option value="queued">Chờ gửi</option>
        <option value="sent">Đã gửi</option>
        <option value="failed">Lỗi</option>
        <option value="skipped">Bỏ qua</option>
      </Select>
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
