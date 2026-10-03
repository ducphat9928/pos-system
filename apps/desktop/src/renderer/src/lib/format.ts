import type { SerialStatus, StockMovementType } from '@pos/shared-types';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  purchase: 'Nhập hàng',
  sale: 'Bán hàng',
  return: 'Khách trả',
  adjustment: 'Điều chỉnh',
  warranty_out: 'Gửi bảo hành',
  warranty_in: 'Nhận bảo hành',
};

export const SERIAL_STATUS_LABEL: Record<SerialStatus, string> = {
  in_stock: 'Trong kho',
  sold: 'Đã bán',
  warranty: 'Đang bảo hành',
  returned: 'Khách trả',
  defective: 'Lỗi',
};
