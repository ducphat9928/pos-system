import type { ID, ISODateString, SyncMeta, VND } from './common.js';
import type { OrderItemOption } from './product-options.js';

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
  /** Bàn / phòng của đơn gọi tại bàn (đơn draft = bàn đang phục vụ). */
  tableId: ID | null;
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
  /** Ghi chú món (vd "ít đá") — in trên phiếu bếp. */
  note: string | null;
  /** Lúc đã gửi bếp; null = món gọi tại bàn chưa gửi bếp. */
  kitchenSentAt: ISODateString | null;
  /** Tuỳ chọn đã chọn (size, topping…) — giá đã cộng vào unitPrice. */
  options: OrderItemOption[];
}

/** Bàn / phòng / ghế (F&B, spa, nail). */
export interface DiningTable extends SyncMeta {
  name: string;
  /** Khu vực, vd "Tầng 1", "Sân vườn" — null = không chia khu. */
  area: string | null;
  sortOrder: number;
  /** Bảng giá giờ (karaoke, bida…) — null = bàn không tính giờ. */
  timeRateId: ID | null;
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
