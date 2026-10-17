import type { OrderStatus, PaymentMethod, SerialStatus, StockAdjustReason, StockMovementType } from '@pos/shared-types';
import type { OrderReturnStatus } from '@shared/ipc';

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  draft: 'Đang phục vụ',
  pending_payment: 'Chờ chuyển khoản',
  paid: 'Đã thanh toán',
  cancelled: 'Đã huỷ',
  refunded: 'Đã hoàn tiền',
};

export const ORDER_STATUS_TONE = {
  draft: 'neutral',
  pending_payment: 'warning',
  paid: 'success',
  cancelled: 'danger',
  refunded: 'neutral',
} as const satisfies Record<OrderStatus, string>;

export const RETURN_STATUS_LABEL: Record<OrderReturnStatus, string> = {
  partial: 'Trả hàng một phần',
  full: 'Đã trả toàn phần',
};

export const RETURN_STATUS_TONE = {
  partial: 'warning',
  full: 'danger',
} as const satisfies Record<OrderReturnStatus, string>;

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tiền mặt',
  vietqr: 'Chuyển khoản',
  card: 'Thẻ',
};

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
  lost: 'Thất lạc',
};

/** Lý do phiếu điều chỉnh (Kiểm kho). */
export const ADJUST_REASON_LABEL: Record<StockAdjustReason, string> = {
  count: 'Kiểm kê — đếm lại cho khớp',
  damaged: 'Hư hỏng',
  lost: 'Mất / thất thoát',
  expired: 'Hết hạn — huỷ',
  other: 'Khác',
};
