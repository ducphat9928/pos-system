import type { CashEntry } from './cashbook.js';
import type { Category, Product, ProductSerial, StockMovement } from './catalog.js';
import type { ID, ISODateString, VND } from './common.js';
import type { Customer, Staff } from './people.js';
import type { Order, OrderItem, Payment } from './sales.js';
import type { ServiceTicket, WarrantyTicket } from './service.js';

/** Bảng tên → kiểu bản ghi; là nguồn sự thật cho danh sách bảng cần đồng bộ. */
export interface SyncEntityMap {
  categories: Category;
  products: Product;
  product_serials: ProductSerial;
  stock_movements: StockMovement;
  customers: Customer;
  staff: Staff;
  orders: Order;
  order_items: OrderItem;
  payments: Payment;
  warranty_tickets: WarrantyTicket;
  service_tickets: ServiceTicket;
  cash_entries: CashEntry;
}

export type SyncTable = keyof SyncEntityMap;

export type SyncChanges = { [T in SyncTable]?: SyncEntityMap[T][] };

/** Desktop → backend: các bản ghi thay đổi từ lần đồng bộ trước. */
export interface SyncPushRequest {
  deviceId: ID;
  changes: SyncChanges;
}

export interface SyncConflict {
  table: SyncTable;
  id: ID;
  /** Bản trên server thắng (mới hơn); client cần ghi đè bản local bằng bản này. */
  serverRecord: SyncEntityMap[SyncTable];
}

export interface SyncPushResponse {
  accepted: number;
  conflicts: SyncConflict[];
  serverTime: ISODateString;
}

/** Backend → desktop: GET /sync/pull?since=<cursor> */
export interface SyncPullResponse {
  changes: SyncChanges;
  /** Truyền lại làm `since` ở lần pull sau. */
  cursor: ISODateString;
  hasMore: boolean;
}

/** Sự kiện chuyển khoản đã chuẩn hoá từ webhook ngân hàng (SePay/Casso...). */
export interface BankTransferEvent {
  provider: string;
  bankTxnId: string;
  amount: VND;
  /** Nội dung chuyển khoản gốc, dùng để dò mã đơn. */
  description: string;
  /** Mã đơn khớp được từ description, null nếu không khớp. */
  matchedOrderCode: string | null;
  accountNumber: string;
  transactedAt: ISODateString;
}

/** Message backend đẩy xuống desktop qua WebSocket. */
export type ServerPushMessage =
  | { type: 'bank_transfer'; payload: BankTransferEvent }
  | { type: 'sync_available'; payload: { cursor: ISODateString } };
