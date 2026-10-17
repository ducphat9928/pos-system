import type { ID, ISODateString, SyncMeta, VND } from './common.js';

export interface Category extends SyncMeta {
  name: string;
  parentId: ID | null;
  sortOrder: number;
}

/** Cách theo dõi tồn kho của sản phẩm. */
export type TrackingMode =
  /** Đếm số lượng (cáp, keo tản nhiệt, ốc...). */
  | 'quantity'
  /** Theo từng serial/IMEI (CPU, VGA, mainboard...) — cần cho bảo hành. */
  | 'serial';

export interface Product extends SyncMeta {
  sku: string;
  barcode: string | null;
  name: string;
  categoryId: ID | null;
  brand: string | null;
  unit: string;
  costPrice: VND;
  salePrice: VND;
  trackingMode: TrackingMode;
  /** Số tháng bảo hành mặc định khi bán. */
  warrantyMonths: number;
  /** Tồn kho hiện tại (với 'serial' = số serial đang 'in_stock'). */
  stockQty: number;
  minStockQty: number;
  isActive: boolean;
  /** Thông số kỹ thuật tự do: socket, chipset, dung lượng... */
  specs: Record<string, string>;
  /** Quản lý theo lô / hạn dùng (chỉ với trackingMode 'quantity', gói có batchExpiry). Bán tự trừ lô hết hạn trước (FEFO). */
  trackBatches: boolean;
  /** Cảnh báo trước hạn dùng bao nhiêu ngày; null/không có = theo cài đặt chung của shop. */
  expiryWarnDays?: number | null;
  /** Hạn dùng (YYYY-MM-DD) sớm nhất trong các lô còn hàng — chỉ đọc, tính tại máy. */
  nearestExpiry?: string | null;
  /** Ảnh sản phẩm: tên file <sha256>.webp (hiển thị qua posimg://), null = chưa có. */
  image: string | null;
  /** Dịch vụ (nail, spa, sửa chữa, công lắp đặt…): không quản lý tồn kho, bán không trừ kho. */
  isService: boolean;
  /** Hiện ở lưới "Chọn nhanh" màn Bán hàng. */
  pinned: boolean;
}

/** Lô hàng của sản phẩm quản lý theo hạn dùng. Số lượng còn lại = tổng stock_movements của lô. */
export interface ProductBatch extends SyncMeta {
  productId: ID;
  /** Số lô in trên bao bì; bỏ trống khi không có. */
  batchNo: string | null;
  /** Hạn dùng dạng YYYY-MM-DD. */
  expiryDate: string;
  costPrice: VND;
  receivedAt: ISODateString;
}

/** lost = kiểm kho không thấy (ra khỏi tồn); tìm lại được thì về in_stock. */
export type SerialStatus = 'in_stock' | 'sold' | 'warranty' | 'returned' | 'defective' | 'lost';

export interface ProductSerial extends SyncMeta {
  productId: ID;
  serial: string;
  status: SerialStatus;
  costPrice: VND;
  receivedAt: ISODateString;
  /** Đơn hàng đã bán serial này (nếu có). */
  orderId: ID | null;
}

export type StockMovementType = 'purchase' | 'sale' | 'return' | 'adjustment' | 'warranty_out' | 'warranty_in';

/** Lý do phiếu điều chỉnh kho (kiểm kho): đếm lại cho khớp, hư hỏng, mất / thất thoát, hết hạn huỷ, khác. */
export type StockAdjustReason = 'count' | 'damaged' | 'lost' | 'expired' | 'other';

export interface StockMovement extends SyncMeta {
  productId: ID;
  serialId: ID | null;
  /** Lô hàng (sản phẩm quản lý theo hạn dùng). */
  batchId: ID | null;
  type: StockMovementType;
  /** Dương = nhập, âm = xuất. */
  qtyChange: number;
  unitCost: VND;
  /** Đơn hàng / phiếu nhập / phiếu bảo hành liên quan. */
  refId: ID | null;
  note: string | null;
  /** Chỉ có ở phiếu điều chỉnh tạo từ Kiểm kho; phiếu cũ / loại khác là null. */
  reason: StockAdjustReason | null;
}
