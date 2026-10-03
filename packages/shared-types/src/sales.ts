import type { ID, ISODateString, SyncMeta, VND } from './common.js';

export type OrderStatus = 'draft' | 'pending_payment' | 'paid' | 'cancelled' | 'refunded';

export interface Order extends SyncMeta {
  /** Mã đơn ngắn, dễ đọc, dùng làm nội dung chuyển khoản VietQR (vd "HD2610030001"). */
  code: string;
  customerId: ID | null;
  staffId: ID;
  status: OrderStatus;
  subtotal: VND;
  discount: VND;
  total: VND;
  paidAmount: VND;
  note: string | null;
  paidAt: ISODateString | null;
}

export interface OrderItem extends SyncMeta {
  orderId: ID;
  productId: ID;
  /** Chụp lại tên lúc bán, để hoá đơn cũ không đổi khi sửa sản phẩm. */
  productName: string;
  serialId: ID | null;
  qty: number;
  unitPrice: VND;
  discount: VND;
  lineTotal: VND;
  warrantyMonths: number;
}

export type PaymentMethod = 'cash' | 'vietqr' | 'card';
export type PaymentStatus = 'pending' | 'confirmed' | 'failed';

export interface Payment extends SyncMeta {
  orderId: ID;
  method: PaymentMethod;
  amount: VND;
  status: PaymentStatus;
  /** Mã giao dịch ngân hàng (với vietqr, lấy từ webhook). */
  bankTxnId: string | null;
  confirmedAt: ISODateString | null;
}
