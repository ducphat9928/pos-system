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
}

export type SerialStatus = 'in_stock' | 'sold' | 'warranty' | 'returned' | 'defective';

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

export interface StockMovement extends SyncMeta {
  productId: ID;
  serialId: ID | null;
  type: StockMovementType;
  /** Dương = nhập, âm = xuất. */
  qtyChange: number;
  unitCost: VND;
  /** Đơn hàng / phiếu nhập / phiếu bảo hành liên quan. */
  refId: ID | null;
  note: string | null;
}
