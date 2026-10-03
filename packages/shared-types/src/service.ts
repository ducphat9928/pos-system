import type { ID, ISODateString, SyncMeta, VND } from './common.js';

export type WarrantyStatus = 'received' | 'sent_to_vendor' | 'returned_from_vendor' | 'completed' | 'rejected';

/** Phiếu bảo hành cho một serial đã bán. */
export interface WarrantyTicket extends SyncMeta {
  code: string;
  serialId: ID;
  orderId: ID;
  customerId: ID | null;
  issue: string;
  status: WarrantyStatus;
  /** Serial mới nếu đổi máy/linh kiện. */
  replacementSerialId: ID | null;
  receivedAt: ISODateString;
  completedAt: ISODateString | null;
  note: string | null;
}

export type ServiceStatus = 'received' | 'diagnosing' | 'waiting_parts' | 'repairing' | 'done' | 'delivered' | 'cancelled';

/** Phiếu nhận máy sửa chữa / dịch vụ kỹ thuật (cài đặt, vệ sinh, IoT...). */
export interface ServiceTicket extends SyncMeta {
  code: string;
  customerId: ID;
  technicianId: ID | null;
  deviceDescription: string;
  issue: string;
  /** Phụ kiện khách để lại kèm máy (sạc, túi...). */
  accessories: string | null;
  status: ServiceStatus;
  estimatedCost: VND | null;
  finalCost: VND | null;
  /** Đơn hàng tạo ra khi thu tiền dịch vụ. */
  orderId: ID | null;
  receivedAt: ISODateString;
  deliveredAt: ISODateString | null;
  note: string | null;
}
