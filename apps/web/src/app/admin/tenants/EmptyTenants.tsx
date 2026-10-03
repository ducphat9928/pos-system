'use client';

import { Store } from 'lucide-react';
import { EmptyState } from '@pos/ui';

/**
 * Client component: icon là hàm React, không truyền được từ Server Component sang client component
 * (Next chỉ cho truyền dữ liệu serialize được). Đặt icon ở phía client.
 */
export function EmptyTenants({ filtered }: { filtered: boolean }) {
  return (
    <EmptyState
      icon={Store}
      title={filtered ? 'Không có cửa hàng phù hợp' : 'Chưa có cửa hàng nào'}
      description={filtered ? 'Thử bỏ bộ lọc hoặc tìm từ khoá khác.' : 'Tạo cửa hàng đầu tiên — cửa hàng của bạn nên là khách hàng số 1.'}
    />
  );
}
