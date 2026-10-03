import type { Category, ID, Product, ProductSerial, SerialStatus, StockMovement, TrackingMode, VND } from '@pos/shared-types';

/** Dữ liệu form tạo/sửa sản phẩm (không gồm các trường SyncMeta và tồn kho). */
export interface ProductInput {
  sku: string;
  barcode: string | null;
  name: string;
  categoryId: ID | null;
  brand: string | null;
  unit: string;
  costPrice: VND;
  salePrice: VND;
  trackingMode: TrackingMode;
  warrantyMonths: number;
  minStockQty: number;
  isActive: boolean;
  specs: Record<string, string>;
}

export interface ProductQuery {
  /** Tìm theo tên, SKU hoặc mã vạch (máy quét mã vạch gõ như bàn phím). */
  search?: string;
  categoryId?: ID | null;
  includeInactive?: boolean;
}

export interface CategoryInput {
  name: string;
  parentId: ID | null;
}

/** Phiếu nhập kho: sản phẩm theo số lượng dùng `qty`, theo serial dùng `serials`. */
export interface StockReceiveInput {
  productId: ID;
  qty?: number;
  serials?: string[];
  unitCost: VND;
  note?: string | null;
  /** Cập nhật giá nhập của sản phẩm thành unitCost. */
  updateCostPrice?: boolean;
}

export interface StockReceiveResult {
  product: Product;
  receivedQty: number;
}

/**
 * API main process cung cấp cho renderer qua `window.pos`.
 * Thêm hàm mới: khai báo ở đây → cài đặt trong main/ipc.ts → preload tự map theo IPC_CHANNELS.
 */
export interface PosApi {
  products: {
    list(query?: ProductQuery): Promise<Product[]>;
    get(id: ID): Promise<Product | null>;
    /** Tạo sản phẩm; initialQty > 0 sẽ ghi một phiếu điều chỉnh tồn kho. */
    create(input: ProductInput, initialQty?: number): Promise<Product>;
    update(id: ID, input: ProductInput): Promise<Product>;
    remove(id: ID): Promise<void>;
  };
  categories: {
    list(): Promise<Category[]>;
    create(input: CategoryInput): Promise<Category>;
  };
  stock: {
    receive(input: StockReceiveInput): Promise<StockReceiveResult>;
    listSerials(productId: ID, status?: SerialStatus): Promise<ProductSerial[]>;
    /** Tìm serial chính xác (quét mã serial khi bán / bảo hành). */
    findSerial(serial: string): Promise<ProductSerial | null>;
    history(productId: ID, limit?: number): Promise<StockMovement[]>;
  };
  app: {
    info(): Promise<{ version: string; deviceId: ID; dbPath: string }>;
  };
}

/** Tên kênh IPC dạng "nhóm:hàm", sinh từ PosApi để không gõ tay sai. */
export const IPC_CHANNELS = {
  products: ['list', 'get', 'create', 'update', 'remove'],
  categories: ['list', 'create'],
  stock: ['receive', 'listSerials', 'findSerial', 'history'],
  app: ['info'],
} as const satisfies { [G in keyof PosApi]: readonly (keyof PosApi[G])[] };

// Lỗi biên dịch ở đây nghĩa là PosApi có hàm chưa được liệt kê trong IPC_CHANNELS.
type MissingChannel = {
  [G in keyof PosApi]: Exclude<keyof PosApi[G], (typeof IPC_CHANNELS)[G][number]>;
}[keyof PosApi];
const _allChannelsListed: [MissingChannel] extends [never] ? true : MissingChannel = true;
void _allChannelsListed;

/** Main luôn trả về dạng này để renderer nhận được thông báo lỗi gọn (không kèm stack của Electron). */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };
