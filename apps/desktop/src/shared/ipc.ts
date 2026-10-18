import type {
  CashEntry,
  CashEntryStatus,
  CashEntryType,
  CashMethod,
  Category,
  Customer,
  DiningTable,
  ID,
  ISODateString,
  LicenseClaims,
  Order,
  OptionGroup,
  OrderItem,
  OrderItemOption,
  OrderStatus,
  Payment,
  PaymentMethod,
  Product,
  ProductBatch,
  ProductSerial,
  SerialStatus,
  Reservation,
  StockAdjustReason,
  StockMovement,
  TimeRate,
  TrackingMode,
  VND,
  DisplayState,
} from '@pos/shared-types';
import type { LicensePhase } from '@pos/shared-types';
import type { CupLabelSettings } from './cup-label';
import type { ReceiptShow } from './receipt';
import type { LoyaltySettings, MemberQuery, MemberSummary, OrderLoyalty, PointEntry } from './loyalty';

export type { LoyaltySettings, LoyaltyTier, MemberQuery, MemberSummary, OrderLoyalty, PointEntry, PointEntryType } from './loyalty';
import type { OrderVoucher, Voucher, VoucherInput, VoucherIssueInput, VoucherQuery } from './vouchers';
export type { OrderVoucher, Voucher, VoucherInput, VoucherIssueInput, VoucherKind, VoucherQuery, VoucherStatus } from './vouchers';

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
  /** Quản lý theo lô / hạn dùng (gói có batchExpiry, chỉ kiểu 'quantity'). */
  trackBatches?: boolean;
  /** Cảnh báo trước hạn dùng N ngày (1–365); null = theo cài đặt chung. */
  expiryWarnDays?: number | null;
  /** Dịch vụ — không quản lý tồn kho (trackingMode phải là 'quantity'). */
  isService?: boolean;
  /** Hiện ở lưới Chọn nhanh khi bán. */
  pinned?: boolean;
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

/** Danh mục kèm số sản phẩm (màn Quản lý danh mục). */
export interface CategoryView extends Category {
  productCount: number;
}

/** Form nhóm tuỳ chọn món (size, topping…). */
export type OptionGroupInput = Pick<OptionGroup, 'name' | 'required' | 'multiple' | 'maxSelect' | 'options' | 'categoryIds' | 'productIds' | 'isActive'>;

/** Phiếu nhập kho: sản phẩm theo số lượng dùng `qty`, theo serial dùng `serials`. */
export interface StockReceiveInput {
  productId: ID;
  qty?: number;
  serials?: string[];
  unitCost: VND;
  note?: string | null;
  /** Cập nhật giá nhập của sản phẩm thành unitCost. */
  updateCostPrice?: boolean;
  /** Sản phẩm quản lý theo lô: số lô (không bắt buộc) + hạn dùng YYYY-MM-DD (bắt buộc). */
  batchNo?: string | null;
  expiryDate?: string | null;
}

/** Lô hàng kèm số lượng còn. */
export interface BatchStock extends ProductBatch {
  remaining: number;
  expired: boolean;
}

/** Lô còn hàng đã / sắp hết hạn (cảnh báo ở màn Sản phẩm). */
export interface ExpiringBatch {
  batchId: ID;
  productId: ID;
  productName: string;
  sku: string;
  unit: string;
  batchNo: string | null;
  expiryDate: string;
  remaining: number;
  expired: boolean;
  /** Số ngày cảnh báo áp cho sản phẩm này (riêng sản phẩm hoặc mặc định của shop). */
  warnDays: number;
}

/** Lô hàng nhập ngay khi tạo sản phẩm quản lý theo lô. */
export interface InitialBatchInput {
  expiryDate: string;
  batchNo?: string | null;
}

/** Sản phẩm còn ≤ mức "Cảnh báo khi tồn ≤" — cần nhập thêm. */
export interface LowStockItem {
  productId: ID;
  productName: string;
  sku: string;
  unit: string;
  stockQty: number;
  minStockQty: number;
  /** Số đã bán (trừ hàng trả) trong 30 ngày qua. */
  sold30d: number;
  /** Còn đủ bán khoảng bao nhiêu ngày theo tốc độ 30 ngày qua; null = không bán được cái nào. */
  daysLeft: number | null;
  /** Gợi ý số lượng nhập: đủ bán 14 ngày và không thấp hơn 2× mức cảnh báo. */
  suggestedQty: number;
}

export interface StockReceiveResult {
  product: Product;
  receivedQty: number;
}

/**
 * Kiểm kho một sản phẩm: gửi SỐ ĐẾM THỰC TẾ, máy ghi phiếu điều chỉnh bằng phần chênh lệch (repos/stock-count.ts).
 * Theo số lượng dùng `counted`; theo lô dùng `batches` (lô không gửi = giữ nguyên, batchId null = hàng không gắn lô);
 * theo serial dùng `missingSerialIds` (đếm không thấy → Thất lạc) và `foundSerialIds` (Thất lạc tìm lại được).
 */
export interface StockCountInput {
  productId: ID;
  reason: StockAdjustReason;
  note?: string | null;
  counted?: number;
  batches?: { batchId: ID | null; counted: number }[];
  missingSerialIds?: ID[];
  foundSerialIds?: ID[];
}

export interface StockCountResult {
  product: Product;
  /** Tổng chênh lệch: dương = dư, âm = thiếu. */
  qtyChange: number;
  /** Chênh lệch theo giá vốn. */
  valueChange: VND;
  /** Số phiếu điều chỉnh đã ghi. */
  movements: number;
}

export interface CustomerInput {
  name: string;
  phone: string | null;
  email?: string | null;
  address?: string | null;
  note?: string | null;
}

export interface CheckoutItemInput {
  productId: ID;
  /** Bắt buộc với sản phẩm quản lý theo serial (khi đó qty = 1). */
  serialId?: ID | null;
  qty: number;
  /** Giá bán thực tế (thu ngân có thể sửa so với giá niêm yết). */
  unitPrice: VND;
  /** Giảm giá cả dòng (không phải mỗi đơn vị). */
  discount: VND;
  /** Tuỳ chọn món đã chọn — giá đã cộng vào unitPrice. */
  options?: OrderItemOption[];
  /** Ghi chú món (ít đá, không hành…), tối đa 200 ký tự. */
  note?: string | null;
}

export type CheckoutPayment =
  /** Tiền mặt: đơn được thanh toán ngay. */
  | { method: 'cash'; received: VND }
  /** Chuyển khoản VietQR: đơn ở trạng thái chờ, giữ hàng; xác nhận bằng orders.confirmPayment. */
  | { method: 'vietqr' };

export interface CheckoutInput {
  items: CheckoutItemInput[];
  customerId: ID | null;
  /** Giảm giá trên tổng đơn, áp dụng sau giảm giá từng dòng. */
  discount: VND;
  note?: string | null;
  payment: CheckoutPayment;
  /** Đổi điểm của khách để trừ tiền (cần customerId, shop bật tích điểm). */
  redeemPoints?: number;
  /** Mã voucher áp cho đơn (trừ sau giảm giá + ưu đãi hạng, trước đổi điểm). */
  voucherCode?: string | null;
}

/** Người đăng nhập máy này (POST /pos/login); máy kích hoạt bằng mã thì không có — coi như chủ shop. */
export interface PosUser {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'cashier';
  mustChangePassword: boolean;
}

/** Trạng thái license trên máy này (tính offline). */
export type LicenseState =
  | { status: 'none'; serverUrl: string; deviceId: ID }
  | { status: 'revoked'; serverUrl: string; deviceId: ID; tenantName: string | null }
  | {
      status: 'active';
      serverUrl: string;
      deviceId: ID;
      claims: LicenseClaims;
      phase: LicensePhase;
      /** Ngày còn lại đến hạn, âm = đã quá hạn. */
      daysLeft: number | null;
      lastRefreshAt: ISODateString | null;
      /** Giờ máy bị lùi so với thời điểm lớn nhất từng thấy → đang tính hạn theo mốc đó. */
      clockRollback: boolean;
      /** Mã mở khoá khẩn cấp còn hiệu lực đến lúc này (null = không có). */
      unlockUntil: ISODateString | null;
      /** Đã bấm "Dùng tạm hôm nay" trong ngày (chỉ có nghĩa khi phase = soft_locked). */
      softBypassToday: boolean;
      /**
       * Bắt buộc lên mạng xác thực định kỳ (chế độ mạng của shop: 7 / 30 ngày). null = license cũ, không giới hạn.
       * exceeded = quá hạn chưa có mạng → khoá bán hàng đến khi làm mới license thành công.
       */
      offline: { maxDays: number; daysLeft: number; exceeded: boolean } | null;
      /**
       * Được tạo đơn mới & in bill không (ADMIN_PLAN mục 5.2):
       * ok/expiring/grace → có; soft_locked → chỉ khi đã "Dùng tạm hôm nay"; suspended/archived → không;
       * mã mở khoá khẩn cấp còn hạn → luôn có.
       */
      canSell: boolean;
    };

/** Hoá đơn cước đang mở của shop (từ máy chủ). */
export interface PosInvoice {
  id: ID;
  code: string;
  total: VND;
  paidAmount: VND;
  dueDate: ISODateString;
  note: string | null;
  items: { description: string; amount: VND }[];
  /** null khi nhà cung cấp chưa cấu hình tài khoản nhận cước. */
  payment: { bankBin: string; accountNo: string; accountName: string; amount: VND; description: string } | null;
}

export interface PosBilling {
  bankConfigured: boolean;
  invoices: PosInvoice[];
  plans?: { code: string; name: string; vertical: 'retail' | 'fnb'; priceMonthly: VND; priceSemiannual: VND; priceYearly: VND }[];
}

export interface CashEntryInput {
  type: CashEntryType;
  amount: VND;
  category: string;
  method: CashMethod;
  note?: string | null;
  /** Bỏ trống = bây giờ. */
  occurredAt?: ISODateString | null;
}

export interface CashbookQuery {
  from?: ISODateString;
  to?: ISODateString;
  type?: CashEntryType;
  status?: CashEntryStatus;
}

/** Tổng hợp thu chi trong kỳ: tiền bán hàng (từ payments) + phiếu nhập tay. */
export interface CashbookSummary {
  salesCash: VND;
  salesTransfer: VND;
  otherIncome: VND;
  expense: VND;
  /** Tổng thu − tổng chi. */
  net: VND;
  /** Riêng tiền mặt: dùng đối chiếu két cuối ngày. */
  cashNet: VND;
  /** Phiếu thu ngân lập đang chờ chủ shop duyệt (mọi ngày, không tính vào các số trên). */
  pending: number;
}

export interface ExportResult {
  /** Đường dẫn file đã lưu; null nếu người dùng bấm Huỷ ở hộp thoại lưu. */
  path: string | null;
  /** Số dòng mỗi sheet (chỉ có với Excel). */
  counts?: Record<string, number>;
}

export interface PrinterSettings {
  /** Tên máy in trong Windows; '' = máy in mặc định. */
  printerName: string;
  paperWidth: 80 | 58;
  /** Tự in hoá đơn ngay sau khi thanh toán xong. */
  autoPrint: boolean;
  copies: number;
  /** Mã QR chuyển khoản ở cuối hoá đơn (cần tài khoản ngân hàng ở Cài đặt). */
  receiptQr: ReceiptQrMode;
  /** Thông tin in trên hoá đơn (tên shop, thu ngân, khách, wifi…) — chủ shop bật / tắt ở Cài đặt. */
  receiptShow: ReceiptShow;
}

/**
 * - unpaid: đơn chờ chuyển khoản + phiếu tạm tính tại bàn — QR kèm số tiền và mã đơn.
 * - always: như unpaid; hoá đơn đã thanh toán cũng in QR tài khoản (không kèm số tiền, tránh khách chuyển trùng).
 * - off: không in.
 */
export type ReceiptQrMode = 'unpaid' | 'always' | 'off';

export interface PrinterInfo {
  name: string;
  displayName: string;
}

export interface ShopSettings {
  shopName: string;
  phone: string;
  address: string;
  /** Mã BIN ngân hàng nhận chuyển khoản (xem shared/banks.ts). */
  bankBin: string;
  bankAccountNo: string;
  /** Tên chủ tài khoản, IN HOA không dấu — hiển thị cho khách đối chiếu. */
  bankAccountName: string;
  /** Lời chào cuối hoá đơn. */
  receiptFooter: string;
  /** Wifi cho khách — in cuối hoá đơn; để trống thì không in dòng đó. */
  wifiName: string;
  wifiPassword: string;
  /** Mặc định cảnh báo trước hạn dùng bao nhiêu ngày (sản phẩm có thể đặt riêng). */
  expiryWarnDays: number;
  /** Ghi chú nhanh khi chọn món (Ít đá, Không hành…) — chủ shop tự tạo, trống = chưa có. */
  quickNotes: string[];
  /** Mục thanh bên chủ shop ẩn đi vì không dùng (id trang, vd "vouchers") — trống = hiện đủ. */
  hiddenNav: string[];
  /** Tích điểm / hạng thẻ thành viên (dùng chung mọi máy của shop). */
  loyalty: LoyaltySettings;
}

export interface OrderItemDetail extends OrderItem {
  /** Chuỗi serial (để hiển thị/in hoá đơn), null với hàng không quản lý serial. */
  serialNumber: string | null;
  /** Dòng tiền giờ (phiên tính giờ đã dừng) — không gửi bếp, không đổi số lượng. */
  timeSessionId: ID | null;
}

/** Trạng thái trả hàng của đơn đã thanh toán (tính từ số lượng đã trả / đã bán). */
export type OrderReturnStatus = 'partial' | 'full';

export interface OrderDetail {
  order: Order;
  /** null = chưa trả món nào. */
  returnStatus?: OrderReturnStatus | null;
  items: OrderItemDetail[];
  payments: Payment[];
  customer: Customer | null;
  staffName: string | null;
  /** Tên bàn của đơn gọi tại bàn. */
  tableName: string | null;
  /** Điểm tích / đổi của đơn (đơn có khách, shop bật tích điểm). */
  loyalty?: OrderLoyalty | null;
  /** Voucher đã áp (số tiền đã gộp trong order.discount). */
  voucher?: OrderVoucher | null;
}

/** Một dòng trong danh sách đơn (đã join sẵn thông tin hiển thị). */
export interface OrderListItem extends Order {
  customerName: string | null;
  customerPhone: string | null;
  itemCount: number;
  paymentMethod: PaymentMethod | null;
  returnStatus: OrderReturnStatus | null;
}

export interface CheckoutResult extends OrderDetail {
  /** Tiền thừa trả khách. */
  change: VND;
  /** Tem dán ly tự in sau thanh toán (null = chưa bật). */
  cupLabels?: AutoCupLabels | null;
}

export interface OrderQuery {
  from?: ISODateString;
  to?: ISODateString;
  status?: OrderStatus;
  /** Lọc đơn đã trả một phần / toàn phần. */
  returnStatus?: OrderReturnStatus;
  /** Mã đơn, tên hoặc SĐT khách. */
  search?: string;
  limit?: number;
}

export interface SalesSummary {
  orderCount: number;
  revenue: VND;
}

/**
 * API main process cung cấp cho renderer qua `window.pos`.
 * Thêm hàm mới: khai báo ở đây → cài đặt trong main/ipc.ts → preload tự map theo IPC_CHANNELS.
 */
// ---------- Tiền vào tài khoản bán hàng (webhook ngân hàng của shop, bước F) ----------

/**
 * Kết quả xử lý một giao dịch tiền vào:
 * - confirmed: khớp đơn chờ chuyển khoản, đủ tiền → đã tự xác nhận
 * - short: khớp đơn nhưng tổng đã chuyển (cộng dồn các lần) còn thiếu → vẫn chờ khách chuyển bù
 * - already_paid: đơn đã thanh toán / huỷ từ trước
 * - unknown_order: có mã HD… nhưng không có đơn đó trên máy này (vd máy POS khác)
 * - no_order: tiền vào không kèm mã đơn → chỉ đọc loa
 */
export type BankEventResult = 'confirmed' | 'short' | 'already_paid' | 'unknown_order' | 'no_order';

export interface BankEventNotice {
  id: number;
  amount: number;
  description: string;
  orderCode: string | null;
  transactedAt: ISODateString;
  result: BankEventResult;
  /** Đơn liên quan (đã cập nhật) khi result = confirmed / short — order.paidAmount = tổng đã nhận. */
  order: OrderDetail | null;
  /** Giao dịch mới (vài phút gần đây) → đọc loa; giao dịch cũ lấy bù khi mở app thì không đọc. */
  fresh: boolean;
}

export interface BankFeedStatus {
  /** null = chưa hỏi được máy chủ lần nào. */
  configured: boolean | null;
  lastOkAt: ISODateString | null;
  lastError: string | null;
  /** Đang giữ kết nối WebSocket với máy chủ (tiền về báo ngay). */
  realtime: boolean;
  /** Gói hiện tại có tự xác nhận đơn qua webhook ngân hàng (features.bankWebhook). null = chưa biết. */
  allowed: boolean | null;
}

/** Kênh main → renderer (không thuộc IPC_CHANNELS vì là sự kiện đẩy xuống). */
export const BANK_EVENT_CHANNEL = 'bank:event';
/** License vừa được làm mới do máy chủ báo (gia hạn, đổi gói, thu hồi máy). */
export const LICENSE_CHANGED_CHANNEL = 'license:changed';

/** Trạng thái tự cập nhật thay đổi (main → renderer). */
export const UPDATE_STATE_CHANNEL = 'update:state';

/** Trạng thái hiển thị cho màn hình khách trên màn hình thứ 2 (main → cửa sổ màn hình khách). */
export const DISPLAY_STATE_CHANNEL = 'display:state';

// ---------- Thiết bị quầy: két tiền, màn hình khách, hộp QR ----------

export interface CounterDeviceSettings {
  cashDrawer: {
    /** Tự mở két ngay khi thanh toán tiền mặt xong. */
    autoOpen: boolean;
    /** Máy in nối két (két cắm cổng RJ11 của máy in); '' = máy in hoá đơn. */
    printerName: string;
  };
  customerScreen: {
    /** Màn hình khách trên màn hình thứ 2 của máy POS. */
    enabled: boolean;
    /** id màn hình (Electron screen); null = tự chọn màn hình không phải màn hình chính. */
    displayId: number | null;
  };
  /** Đã ghép hộp QR / máy tính bảng → đẩy trạng thái lên máy chủ. */
  remoteDisplays: boolean;
}

export interface ScreenInfo {
  id: number;
  label: string;
  primary: boolean;
}

/** Hộp QR / máy tính bảng đã ghép với máy POS này (backend display_devices). */
export interface DisplayDevice {
  id: ID;
  name: string;
  userAgent: string | null;
  createdAt: ISODateString;
  lastSeenAt: ISODateString | null;
  online: boolean;
}

export interface PosEvents {
  /** Trả về hàm huỷ đăng ký. */
  onBankEvent(cb: (e: BankEventNotice) => void): () => void;
  onLicenseChanged(cb: () => void): () => void;
  onUpdateState(cb: (s: UpdateState) => void): () => void;
  onQrRequests(cb: (s: QrFeedState) => void): () => void;
  /** Cửa sổ màn hình khách: trạng thái mới từ quầy. */
  onDisplayState(cb: (s: DisplayState) => void): () => void;
}

// ---------- Tự cập nhật app (bước K2) ----------

/**
 * - disabled: bản chạy dev, không tự cập nhật
 * - idle: chưa có bản mới (hoặc chưa kiểm); `blocked` nêu lý do không kiểm (chưa kích hoạt, gói đang khoá)
 * - downloading: đang tải nền bản `version`
 * - ready: đã tải xong — tự cài khi đóng app, hoặc bấm "Cài ngay"
 */
export interface UpdateState {
  status: 'disabled' | 'idle' | 'checking' | 'downloading' | 'ready' | 'error';
  currentVersion: string;
  /** Bản mới (khi downloading / ready). */
  version: string | null;
  /** 0–100 khi downloading. */
  percent: number;
  lastCheckAt: ISODateString | null;
  error: string | null;
  blocked: string | null;
}

// ---------- Đồng bộ cloud (bước H) ----------

export interface SyncStatus {
  /** Máy đã kích hoạt và gói có cloudSync. */
  enabled: boolean;
  running: boolean;
  lastSyncAt: ISODateString | null;
  /** Lỗi mạng / máy chủ lần gần nhất (null = ổn). */
  lastError: string | null;
  /** Máy chủ từ chối (khoá cứng 402 / gói không có đồng bộ 403) — dữ liệu vẫn giữ, gia hạn xong tự đẩy bù. */
  blocked: string | null;
  /** Số bản ghi chưa đẩy lên. */
  pending: number;
  /** Bản ghi kéo về bị bỏ qua vì trùng khoá không gộp được (vd mã đơn) — trong phiên chạy này. */
  conflicts: number;
  /** Tổng số bản ghi đã gộp (cùng SKU / mã vạch / serial / SĐT / tên danh mục tạo ở hai máy). */
  merged: number;
  recentMerges: { entity: string; label: string | null; mergedAt: ISODateString }[];
}

// ---------- Vận hành: sao lưu tự động + log lỗi (bước K4) ----------

export interface AutoBackupStatus {
  /** Thư mục sao lưu tự động (%APPDATA%/<app>/backups). */
  dir: string;
  /** Số bản giữ lại. */
  keep: number;
  count: number;
  lastAt: ISODateString | null;
  lastSize: number | null;
  lastError: string | null;
}

// ---------- Báo cáo doanh thu (bước R) ----------

/** Lọc báo cáo: khung giờ [hourFrom, hourTo) theo giờ máy (hourFrom > hourTo = qua đêm), theo món hoặc danh mục. */
export interface ReportFilter {
  hourFrom?: number;
  hourTo?: number;
  productId?: ID | null;
  categoryId?: ID | null;
}

/** Doanh thu theo khoảng ngày (YYYY-MM-DD, giờ máy), chỉ đơn đã thanh toán. */
export interface SalesReport {
  from: string;
  to: string;
  /** Bộ lọc đã áp (đã chuẩn hoá). Lọc món / danh mục: doanh thu tính theo dòng hàng, chưa chia giảm giá cả đơn. */
  filter: { hourFrom: number; hourTo: number; productId: ID | null; categoryId: ID | null };
  orders: number;
  /** Tổng số lượng món đã bán. */
  qty: number;
  /** Doanh thu thuần = tiền đơn đã thanh toán − tiền hoàn trả hàng (theo ngày trả). */
  revenue: VND;
  /** Tiền hoàn trả hàng trong khoảng. */
  refunds: VND;
  /** Giá vốn theo phiếu kho lúc bán. */
  cost: VND;
  profit: VND;
  days: { day: string; orders: number; revenue: VND; refunds: VND; cost: VND; profit: VND }[];
  /** Theo giờ trong ngày (0–23), chỉ giờ có bán. */
  hours: { hour: number; orders: number; revenue: VND; qty: number }[];
  /** Theo món (tối đa 500), doanh thu cao trước. */
  items: { productId: ID; name: string; qty: number; revenue: VND; cost: VND; profit: VND }[];
  topProducts: { name: string; qty: number; revenue: VND }[];
  /** Theo phương thức thanh toán (trống khi lọc theo món). */
  methods: { method: string; amount: VND }[];
}

/** Một ngày: mặt hàng đã bán + danh sách đơn. */
export interface DayReport {
  date: string;
  orderCount: number;
  /** Đã trừ tiền hoàn trả hàng trong ngày. */
  revenue: VND;
  refunds: VND;
  cost: VND;
  profit: VND;
  /** revenue mặt hàng = tổng dòng (trước giảm giá cả đơn). */
  items: { productId: ID; name: string; qty: number; revenue: VND; cost: VND; profit: VND }[];
  orders: { id: ID; code: string; createdAt: ISODateString; total: VND; cost: VND; itemCount: number; method: string | null; customerName: string | null }[];
}

// ---------- In tem mã vạch (bước Q) ----------

export type LabelSize = '40x30' | '50x30' | '35x22';

export interface LabelSettings {
  /** Máy in tem; '' = máy in mặc định của Windows. */
  printerName: string;
  size: LabelSize;
  showPrice: boolean;
  showShopName: boolean;
}

export interface LabelItem {
  productId: ID;
  copies: number;
}

// ---------- Trả hàng (bước T) ----------

export interface ReturnableItem {
  orderItemId: ID;
  productId: ID;
  productName: string;
  serialNumber: string | null;
  soldQty: number;
  returnedQty: number;
  /** Tiền hoàn gợi ý / đơn vị (đã chia giảm giá cả đơn). */
  unitRefund: VND;
}

export interface ReturnInput {
  orderId: ID;
  items: { orderItemId: ID; qty: number; refundAmount?: VND }[];
  refundMethod: 'cash' | 'bank' | 'none';
  /** true = nhập lại kho; false = hàng lỗi, không nhập lại. */
  restock: boolean;
  reason?: string | null;
}

export interface OrderReturn {
  id: ID;
  code: string;
  createdAt: ISODateString;
  refundAmount: VND;
  refundMethod: 'cash' | 'bank' | 'none';
  restock: boolean;
  reason: string | null;
  items: { productName: string; qty: number; refundAmount: VND }[];
}

// ---------- Bàn / order tại bàn (bước I1) ----------

export interface TableInput {
  name: string;
  area: string | null;
  /** Bảng giá giờ; bỏ trống (undefined) = giữ nguyên, null = bỏ tính giờ. */
  timeRateId?: ID | null;
}

export type TimeRateInput = Pick<TimeRate, 'name' | 'pricePerHour' | 'blockMinutes' | 'minMinutes' | 'windows' | 'isActive'>;

/** Đồng hồ tính giờ của bàn (đang chạy / tạm dừng) kèm tiền tạm tính tới lúc hỏi. */
export interface TimerView {
  sessionId: ID;
  rateId: ID;
  rateName: string;
  startedAt: ISODateString;
  paused: boolean;
  /** Phút thực tế đã dùng (trừ lúc tạm dừng). */
  minutes: number;
  billedMinutes: number;
  amount: VND;
  /** Giá/giờ đang áp dụng lúc này (theo khung giờ). */
  pricePerHourNow: VND;
}

/** Bàn kèm đơn đang mở (draft = đang phục vụ, pending_payment = chờ chuyển khoản). */
export interface TableView extends DiningTable {
  order: {
    id: ID;
    code: string;
    status: 'draft' | 'pending_payment';
    total: VND;
    itemCount: number;
    /** Số món chưa gửi bếp. */
    unsentCount: number;
    openedAt: ISODateString;
  } | null;
  timer: TimerView | null;
  /** Lịch đặt sắp tới (trong 2 giờ tới hoặc đang trễ) của bàn. */
  reservation: { id: ID; customerName: string; startAt: ISODateString; partySize: number; late: boolean } | null;
}

// ---------- Đặt chỗ / lịch hẹn ----------

export type ReservationInput = Pick<
  Reservation,
  'customerName' | 'phone' | 'tableId' | 'staffName' | 'service' | 'startAt' | 'durationMinutes' | 'partySize' | 'deposit' | 'depositMethod' | 'note'
>;

export interface ReservationView extends Reservation {
  tableName: string | null;
  /** Quá giờ hẹn mà khách chưa tới. */
  late: boolean;
}

export interface TableItemInput {
  productId: ID;
  qty: number;
  note?: string | null;
  /** Tuỳ chọn món (size, topping…) — đơn giá = giá món + giá tuỳ chọn. */
  options?: OrderItemOption[];
}

/** Sửa một dòng món. qty = 0 → bỏ món. Món đã gửi bếp: giảm = in phiếu huỷ, tăng = thêm dòng mới chưa gửi. */
export interface TableItemUpdate {
  qty?: number;
  note?: string | null;
  /** Đổi tuỳ chọn (size, topping…): giá tính lại = giá gốc + tuỳ chọn mới. Không đi cùng qty / unitPrice. */
  options?: OrderItemOption[];
  unitPrice?: VND;
  discount?: VND;
}

export interface PayDraftInput {
  orderId: ID;
  customerId: ID | null;
  discount: VND;
  note?: string | null;
  payment: CheckoutPayment;
  /** Trừ tiền cọc đặt chỗ (chỉ khi trả tiền mặt): payment.received là tiền khách đưa thêm. */
  applyDeposit?: boolean;
  /** Đổi điểm của khách để trừ tiền. */
  redeemPoints?: number;
  voucherCode?: string | null;
}

/** Máy in bếp / bar — theo từng máy POS (không đồng bộ). */
export interface KitchenPrinterSettings {
  enabled: boolean;
  /** Tên máy in trong Windows (máy in LAN cũng cài như máy in thường); '' = máy in mặc định. */
  printerName: string;
  paperWidth: 80 | 58;
  copies: number;
  /** In ghi chú món (ít đá, không hành…) trên phiếu bếp — cài riêng từng cửa hàng (mỗi cửa hàng một file DB). */
  printNotes: boolean;
}

export interface KitchenSendResult {
  /** Số dòng món vừa gửi. */
  sent: number;
  /** false = chưa bật máy in bếp, chỉ đánh dấu đã gửi. */
  printed: boolean;
  /** Tem dán ly tự in kèm (null = chưa bật). */
  cupLabels?: AutoCupLabels | null;
}

// ---------- Hỗ trợ & sự cố ----------

/** Hồ sơ nhà cung cấp (Admin → Hồ sơ nhà cung cấp). */
export interface SupportInfo {
  name: string | null;
  phone: string | null;
  /** Link Zalo (https://zalo.me/…). */
  zalo: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  facebook: string | null;
  hours: string | null;
}

export interface IncidentReportInput {
  category: import('@pos/shared-types').IncidentCategory;
  severity: import('@pos/shared-types').IncidentSeverity;
  description: string;
  contactName?: string | null;
  contactPhone?: string | null;
  /** Lỗi vừa gặp (nếu mở từ thông báo lỗi). */
  errorText?: string | null;
}

// ---------- Chấm công (gói có payroll) ----------

export interface AttendanceEmployee {
  id: ID;
  name: string;
  position: string | null;
  hasPin: boolean;
  /** Đang trong ca từ lúc này; null = chưa vào ca. */
  openSince: ISODateString | null;
  /** Vào ca lúc này bị trễ quá mức cho phép (phút) → phải nhập lý do; null = không trễ. */
  lateMinutes: number | null;
}

/** excused: trễ trong mức cho phép; pending / approved / rejected: chờ / đã / không được chủ shop duyệt. */
export type LateStatus = 'excused' | 'pending' | 'approved' | 'rejected';

export interface PunchResult {
  action: 'in' | 'out';
  name: string;
  at: ISODateString;
  /** Số phút của ca vừa ra (action = out). */
  minutes: number;
  lateMinutes: number | null;
  lateStatus: LateStatus | null;
}

/** Công của nhân viên ~35 ngày gần đây (xem bằng PIN). */
export interface MyAttendance {
  name: string;
  shifts: {
    id: ID;
    /** Ngày làm YYYY-MM-DD (giờ Việt Nam). */
    day: string;
    checkIn: ISODateString;
    checkOut: ISODateString | null;
    /** Loại thực tính — ca ngày nghỉ = tăng ca. */
    kind: 'regular' | 'overtime';
    /** Số phút được tính công; null = chưa ra ca. */
    minutes: number | null;
    lateMinutes: number | null;
    lateReason: string | null;
    lateStatus: LateStatus | null;
  }[];
}

/** Kết quả tự in tem dán ly sau thanh toán / gửi bếp — lỗi máy in tem không làm hỏng thao tác chính. */
export interface AutoCupLabels {
  printed: number;
  error?: string;
}

// ---------- Gọi món QR tại bàn (bước I1+) ----------

export interface QrRequestItem {
  productId: ID;
  name: string;
  qty: number;
  unitPrice: VND;
  note: string | null;
}

/** Yêu cầu gọi món từ điện thoại khách, đang chờ nhân viên nhận / từ chối. */
export interface QrRequest {
  id: number;
  tableId: ID;
  tableName: string;
  items: QrRequestItem[];
  total: VND;
  note: string | null;
  createdAt: ISODateString;
}

export interface QrFeedState {
  /** Gói có qrOrder (theo máy chủ); null = chưa hỏi được. */
  allowed: boolean | null;
  requests: QrRequest[];
  lastError: string | null;
}

export interface TableQr {
  tableId: ID;
  tableName: string;
  url: string;
  /** Ảnh mã QR (data URL PNG). */
  dataUrl: string;
}

export interface QrAcceptResult {
  detail: OrderDetail;
  /** Món không có trên máy này (chưa đồng bộ về / đã xoá) nên không thêm được. */
  skipped: string[];
  kitchen: KitchenSendResult | null;
}

/** Danh sách yêu cầu gọi món QR thay đổi (main → renderer). */
export const QR_EVENT_CHANNEL = 'qr:requests';

export interface PosApi {
  products: {
    list(query?: ProductQuery): Promise<Product[]>;
    get(id: ID): Promise<Product | null>;
    /** Tạo sản phẩm; initialQty > 0 sẽ ghi một phiếu điều chỉnh tồn kho (sản phẩm theo lô: kèm hạn dùng của lô). */
    create(input: ProductInput, initialQty?: number, initialBatch?: InitialBatchInput | null): Promise<Product>;
    update(id: ID, input: ProductInput): Promise<Product>;
    remove(id: ID): Promise<void>;
    /** Đặt ảnh (WebP đã thu nhỏ ở renderer, ≤ 200 KB) hoặc xoá ảnh (null). */
    setImage(id: ID, webp: Uint8Array | null): Promise<Product>;
  };
  categories: {
    list(): Promise<Category[]>;
    create(input: CategoryInput): Promise<Category>;
    /** Danh mục kèm số sản phẩm đang có. */
    listWithCounts(): Promise<CategoryView[]>;
    rename(id: ID, name: string): Promise<Category>;
    /** Xoá danh mục: sản phẩm trong đó thành chưa phân loại. */
    remove(id: ID): Promise<void>;
    /** Sắp xếp lại theo thứ tự id (tab ở màn Bán hàng theo thứ tự này). */
    reorder(ids: ID[]): Promise<void>;
  };
  options: {
    /** Nhóm tuỳ chọn món (cả nhóm đang tắt). */
    list(): Promise<OptionGroup[]>;
    /** id = null → thêm nhóm mới. */
    save(id: ID | null, input: OptionGroupInput): Promise<OptionGroup>;
    remove(id: ID): Promise<void>;
    reorder(ids: ID[]): Promise<void>;
  };
  stock: {
    receive(input: StockReceiveInput): Promise<StockReceiveResult>;
    /** Kiểm kho: nhập số đếm thực tế → phiếu điều chỉnh ± (chủ cửa hàng / quản lý). */
    count(input: StockCountInput): Promise<StockCountResult>;
    listSerials(productId: ID, status?: SerialStatus): Promise<ProductSerial[]>;
    /** Tìm serial chính xác (quét mã serial khi bán / bảo hành). */
    findSerial(serial: string): Promise<ProductSerial | null>;
    history(productId: ID, limit?: number): Promise<StockMovement[]>;
    /** Các lô còn hàng của sản phẩm (hết hạn sớm nhất trước). */
    listBatches(productId: ID): Promise<BatchStock[]>;
    /** Lô còn hàng đã hết hạn hoặc sắp hết hạn: trong `days` ngày, bỏ trống = theo số ngày cảnh báo của từng sản phẩm / shop. */
    expiringBatches(days?: number): Promise<ExpiringBatch[]>;
    /** Sản phẩm đang bán (trừ dịch vụ) có tồn ≤ mức cảnh báo, hết hàng trước. */
    lowStock(): Promise<LowStockItem[]>;
  };
  customers: {
    /** Tìm theo SĐT (ưu tiên khớp chính xác) hoặc tên. */
    search(query: string): Promise<Customer[]>;
    create(input: CustomerInput): Promise<Customer>;
    update(id: ID, input: CustomerInput): Promise<Customer>;
    /** Danh sách khách kèm điểm, hạng, tổng chi tiêu. */
    list(query?: MemberQuery): Promise<MemberSummary[]>;
    member(id: ID): Promise<MemberSummary>;
    /** Quét QR / gõ mã thẻ thành viên (TV + 10 số). */
    findByMemberCode(code: string): Promise<Customer | null>;
    pointHistory(id: ID): Promise<PointEntry[]>;
    /** Chủ shop cộng (+) / trừ (−) điểm tay, bắt buộc ghi lý do. */
    adjustPoints(id: ID, points: number, note: string): Promise<MemberSummary>;
  };
  orders: {
    checkout(input: CheckoutInput): Promise<CheckoutResult>;
    get(id: ID): Promise<OrderDetail | null>;
    list(query?: OrderQuery): Promise<OrderListItem[]>;
    /** Đơn đang chờ chuyển khoản (mọi ngày) — để nhắc thu ngân xử lý. */
    countPending(): Promise<number>;
    /** Số đơn đã thanh toán và doanh thu trong khoảng thời gian. */
    summary(from: ISODateString, to: ISODateString): Promise<SalesSummary>;
    /** Xác nhận đã nhận tiền cho đơn chờ chuyển khoản. */
    confirmPayment(orderId: ID, bankTxnId?: string | null): Promise<OrderDetail>;
    /** Huỷ đơn chờ thanh toán: trả hàng về kho, serial về trạng thái trong kho (đơn tại bàn → quay lại đang phục vụ). */
    cancel(orderId: ID, reason?: string | null): Promise<OrderDetail>;
  };
  tables: {
    list(): Promise<TableView[]>;
    /** id = null → thêm bàn mới. */
    save(id: ID | null, input: TableInput): Promise<DiningTable>;
    /** Tạo nhanh nhiều bàn (bỏ qua tên đã có), trả về số bàn đã tạo. */
    createMany(names: string[], area: string | null): Promise<number>;
    remove(id: ID): Promise<void>;
    /** Đơn đang mở của bàn (draft / chờ chuyển khoản). */
    order(tableId: ID): Promise<OrderDetail | null>;
    /** Gọi thêm món; bàn trống thì mở đơn mới. */
    addItems(tableId: ID, items: TableItemInput[]): Promise<OrderDetail>;
    /** null = đã bỏ hết món, bàn trống lại. */
    updateItem(itemId: ID, patch: TableItemUpdate): Promise<OrderDetail | null>;
    /** In phiếu bếp các món chưa gửi. */
    sendToKitchen(orderId: ID): Promise<KitchenSendResult>;
    /** Chuyển bàn; bàn đích đang có khách thì gộp món vào đơn của bàn đích. null = không còn gì (bàn trống). */
    move(fromTableId: ID, toTableId: ID): Promise<OrderDetail | null>;
    /** Huỷ cả đơn của bàn (khách về, gọi nhầm bàn). */
    cancel(tableId: ID, reason?: string | null): Promise<void>;
    pay(input: PayDraftInput): Promise<CheckoutResult>;
    getKitchenPrinter(): Promise<KitchenPrinterSettings>;
    updateKitchenPrinter(input: KitchenPrinterSettings): Promise<KitchenPrinterSettings>;
    printKitchenTest(): Promise<void>;
    /** Bảng giá giờ (karaoke, bida…). */
    rates(): Promise<TimeRate[]>;
    /** id = null → thêm bảng giá mới. */
    saveRate(id: ID | null, input: TimeRateInput): Promise<TimeRate>;
    removeRate(id: ID): Promise<void>;
    timer(tableId: ID): Promise<TimerView | null>;
    /** Bắt đầu tính giờ; bàn trống thì mở đơn mới. */
    startTimer(tableId: ID): Promise<TimerView>;
    pauseTimer(tableId: ID): Promise<TimerView>;
    resumeTimer(tableId: ID): Promise<TimerView>;
    /** Dừng giờ: tiền giờ thành một dòng của đơn. null = dưới 1 phút và đơn không còn gì (bàn trống lại). */
    stopTimer(tableId: ID): Promise<OrderDetail | null>;
  };
  reservations: {
    /** Lịch trong khoảng [from, to). */
    list(from: ISODateString, to: ISODateString): Promise<ReservationView[]>;
    /** id = null → đặt mới (tiền cọc ghi phiếu thu). */
    save(id: ID | null, input: ReservationInput): Promise<ReservationView>;
    /** Khách tới: mở đơn ở bàn đã xếp (phòng tính giờ thì bắt đầu giờ). */
    checkIn(id: ID): Promise<ReservationView>;
    /** Huỷ lịch; refund = hoàn cọc (phiếu chi). */
    cancel(id: ID, refund: boolean): Promise<ReservationView>;
    /** Khách không tới — giữ cọc. */
    noShow(id: ID): Promise<ReservationView>;
    /** Cọc chưa trừ của đơn (thanh toán tiền mặt thì trừ). */
    depositFor(orderId: ID): Promise<{ reservationId: ID; customerName: string; amount: VND } | null>;
  };
  qr: {
    state(): Promise<QrFeedState>;
    /** Hỏi máy chủ ngay. */
    refresh(): Promise<QrFeedState>;
    /** Mã QR của bàn (cần mạng); regenerate = đổi mã mới, mã cũ đã in hết dùng được. */
    tableQr(tableId: ID, regenerate?: boolean): Promise<TableQr>;
    /** In mã QR các bàn ra máy in hoá đơn (dán lên bàn). Trả về số mã đã in. */
    printTables(tableIds: ID[]): Promise<number>;
    /** Nhận: món vào đơn của bàn (tự gửi bếp nếu bật máy in bếp). */
    accept(id: number): Promise<QrAcceptResult>;
    reject(id: number, reason?: string | null): Promise<void>;
  };
  settings: {
    get(): Promise<ShopSettings>;
    update(input: ShopSettings): Promise<ShopSettings>;
  };
  cashbook: {
    list(query?: CashbookQuery): Promise<CashEntry[]>;
    create(input: CashEntryInput): Promise<CashEntry>;
    /** Xoá mềm phiếu nhập nhầm (thu ngân: chỉ phiếu chưa duyệt). */
    remove(id: ID): Promise<void>;
    /** Chủ shop duyệt / từ chối phiếu thu ngân lập; từ chối phải có lý do. */
    review(id: ID, approve: boolean, note?: string | null): Promise<CashEntry>;
    summary(from?: ISODateString, to?: ISODateString): Promise<CashbookSummary>;
  };
  sync: {
    status(): Promise<SyncStatus>;
    now(): Promise<SyncStatus>;
    /** Bỏ dữ liệu trên máy (đã đồng bộ hết) và tải lại từ máy chủ — app tự khởi động lại. */
    reloadFromServer(): Promise<void>;
  };
  bank: {
    status(): Promise<BankFeedStatus>;
    /** Hỏi máy chủ ngay (vd vừa hiện mã QR) thay vì đợi lượt kế tiếp. */
    poke(): Promise<void>;
  };
  license: {
    get(): Promise<LicenseState>;
    /** Kích hoạt bằng mã Admin cấp; serverUrl bỏ trống = dùng địa chỉ đã lưu. */
    activate(code: string, serverUrl?: string): Promise<LicenseState>;
    /** Đăng nhập tài khoản chủ shop / thu ngân: máy chủ tự kích hoạt máy này (tính vào số máy của gói). */
    login(email: string, password: string, serverUrl?: string): Promise<LicenseState>;
    /** Bỏ license trên máy (dữ liệu bán hàng giữ nguyên, đơn chưa đồng bộ gửi sau khi đăng nhập lại). */
    logout(): Promise<LicenseState>;
    /** Người đang đăng nhập; null = máy kích hoạt bằng mã. */
    user(): Promise<PosUser | null>;
    /** Lấy license mới nhất từ máy chủ (gói/hạn mới). Offline → giữ license cũ, báo lỗi. */
    refresh(): Promise<LicenseState>;
    /** Hoá đơn cước đang mở + bảng giá (cần mạng). */
    billing(): Promise<PosBilling>;
    /** Tạo (hoặc lấy lại) hoá đơn gia hạn; đang dùng thử thì phải chọn gói. */
    renew(opts?: { planCode?: string; billingCycle?: 'monthly' | 'semiannual' | 'yearly' }): Promise<PosBilling>;
    /** Dán mã mở khoá khẩn cấp (Admin gửi qua Zalo) — kiểm chữ ký offline. */
    applyUnlock(code: string): Promise<LicenseState>;
    /** Khoá mềm: dùng tạm đến hết hôm nay (1 lần/ngày). */
    useSoftLockToday(): Promise<LicenseState>;
    /**
     * Gọi khi bắt đầu đơn mới (thêm món đầu tiên vào giỏ). Được phép → main cấp "suất bán"
     * để đơn này thanh toán xong kể cả khi vừa chạm mốc khoá — không bao giờ khoá giữa đơn.
     */
    beginSale(): Promise<{ ok: boolean; reason?: string }>;
    /** Giỏ hàng đã trống (thanh toán xong / xoá giỏ) — hết "đơn đang bán", cho phép cài bản cập nhật. */
    endSale(): Promise<void>;
  };
  update: {
    state(): Promise<UpdateState>;
    /** Kiểm bản mới ngay (bình thường tự kiểm lúc mở app + mỗi 6 giờ). */
    check(): Promise<UpdateState>;
    /** Đóng app, cài bản đã tải và mở lại. Từ chối khi đang có đơn dở. */
    installNow(): Promise<void>;
  };
  data: {
    /** Xuất toàn bộ dữ liệu ra một file Excel nhiều sheet (luôn được phép, kể cả khi hết hạn gói). */
    exportExcel(): Promise<ExportResult>;
    /** Sao lưu nguyên database ra file .sqlite. */
    backupDatabase(): Promise<ExportResult>;
    /** Mở thư mục chứa file vừa xuất. */
    showInFolder(path: string): Promise<void>;
  };
  printer: {
    list(): Promise<PrinterInfo[]>;
    getSettings(): Promise<PrinterSettings>;
    updateSettings(input: PrinterSettings): Promise<PrinterSettings>;
    /** In hoá đơn của đơn hàng; `cash` chỉ truyền khi in ngay sau thanh toán tiền mặt. */
    printOrder(orderId: ID, opts?: { cash?: { received: VND; change: VND }; reprint?: boolean }): Promise<void>;
    printTest(): Promise<void>;
    /** In thẻ thành viên (QR mã thẻ) ra máy in hoá đơn. */
    printMemberCard(customerId: ID): Promise<void>;
    /** In phiếu voucher (mã + QR) ra máy in hoá đơn; trả về số phiếu đã in. */
    printVouchers(ids: ID[]): Promise<number>;
  };
  app: {
    info(): Promise<{ version: string; deviceId: ID; dbPath: string }>;
  };
  returns: {
    /** Các dòng của đơn còn trả được. */
    returnable(orderId: ID): Promise<ReturnableItem[]>;
    list(orderId: ID): Promise<OrderReturn[]>;
    create(input: ReturnInput): Promise<OrderReturn>;
  };
  /** Hỗ trợ: hồ sơ nhà cung cấp (hotline / Zalo…) + báo cáo sự cố về Admin. */
  support: {
    info(): Promise<SupportInfo>;
    report(input: IncidentReportInput): Promise<{ code: string }>;
  };
  /** Chấm công bằng PIN (gói có payroll) — gọi thẳng máy chủ, cần mạng. */
  attendance: {
    employees(): Promise<AttendanceEmployee[]>;
    /** lateReason: bắt buộc khi vào ca trễ quá mức cho phép. */
    punch(employeeId: ID, pin: string, lateReason?: string): Promise<PunchResult>;
    mine(employeeId: ID, pin: string): Promise<MyAttendance>;
  };
  /** Tem dán ly / món (cafe, trà sữa) — in bằng máy in tem. */
  cupLabels: {
    getSettings(): Promise<CupLabelSettings>;
    updateSettings(input: CupLabelSettings): Promise<CupLabelSettings>;
    /** HTML tem mẫu theo cài đặt đang chỉnh (chưa lưu). */
    preview(input: CupLabelSettings): Promise<string>;
    printTest(): Promise<void>;
    /** In tem cả đơn hoặc vài món; trả số tem đã gửi in. */
    printOrder(orderId: ID, itemIds?: ID[]): Promise<number>;
  };
  labels: {
    getSettings(): Promise<LabelSettings>;
    updateSettings(input: LabelSettings): Promise<LabelSettings>;
    /** HTML các tem (xem trước trong iframe). */
    preview(items: LabelItem[]): Promise<string>;
    /** In tem, trả về số tem đã gửi in. */
    print(items: LabelItem[]): Promise<number>;
  };
  /** Voucher / mã giảm giá: chủ shop phát hành, thu ngân nhập mã khi thanh toán. */
  vouchers: {
    list(query?: VoucherQuery): Promise<Voucher[]>;
    /** Sửa một voucher (mã chưa dùng mới đổi được giá trị); id = null → thêm một mã. */
    save(id: ID | null, input: VoucherInput): Promise<Voucher>;
    /** Phát hành: một mã chung, nhiều mã dùng một lần, hoặc mỗi khách một mã. */
    issue(input: VoucherIssueInput): Promise<Voucher[]>;
    /** Xoá voucher chưa ai dùng (đã dùng thì tắt). */
    remove(id: ID): Promise<void>;
    /** Kiểm mã lúc thanh toán (còn hạn, còn lượt, đúng khách, đủ đơn tối thiểu). */
    check(code: string, customerId: ID | null, subtotal: VND): Promise<Voucher>;
  };
  reports: {
    sales(from: string, to: string, filter?: ReportFilter): Promise<SalesReport>;
    day(date: string, filter?: ReportFilter): Promise<DayReport>;
  };
  ops: {
    backupStatus(): Promise<AutoBackupStatus>;
    /** Sao lưu ngay bản của hôm nay (ghi đè bản cùng ngày). */
    backupNow(): Promise<AutoBackupStatus>;
    openBackupFolder(): Promise<void>;
    /** Lưu log lỗi + thông tin máy ra file .txt để gửi hỗ trợ. */
    exportLogs(): Promise<ExportResult>;
  };
  /** Thiết bị quầy: két tiền, màn hình khách (màn hình thứ 2), hộp QR / máy tính bảng. */
  devices: {
    getSettings(): Promise<CounterDeviceSettings>;
    updateSettings(input: CounterDeviceSettings): Promise<CounterDeviceSettings>;
    openDrawer(): Promise<void>;
    screens(): Promise<ScreenInfo[]>;
    openScreen(): Promise<void>;
    closeScreen(): Promise<void>;
    /** Đẩy trạng thái (giỏ hàng, mã QR, đã thanh toán…) tới màn hình khách + hộp QR. */
    push(state: DisplayState): Promise<void>;
    /** Trạng thái gần nhất (cửa sổ màn hình khách vừa mở). */
    current(): Promise<DisplayState | null>;
    /** Mã ghép 6 số + đường dẫn trang màn hình khách (kèm mã) để máy tính bảng quét. */
    pair(): Promise<{ code: string; expiresAt: ISODateString; url: string }>;
    list(): Promise<DisplayDevice[]>;
    rename(id: ID, name: string): Promise<void>;
    remove(id: ID): Promise<void>;
  };
}

/** Tên kênh IPC dạng "nhóm:hàm", sinh từ PosApi để không gõ tay sai. */
export const IPC_CHANNELS = {
  products: ['list', 'get', 'create', 'update', 'remove', 'setImage'],
  categories: ['list', 'create', 'listWithCounts', 'rename', 'remove', 'reorder'],
  options: ['list', 'save', 'remove', 'reorder'],
  stock: ['receive', 'count', 'listSerials', 'findSerial', 'history', 'listBatches', 'expiringBatches', 'lowStock'],
  customers: ['search', 'create', 'update', 'list', 'member', 'findByMemberCode', 'pointHistory', 'adjustPoints'],
  orders: ['checkout', 'get', 'list', 'countPending', 'summary', 'confirmPayment', 'cancel'],
  reservations: ['list', 'save', 'checkIn', 'cancel', 'noShow', 'depositFor'],
  qr: ['state', 'refresh', 'tableQr', 'printTables', 'accept', 'reject'],
  tables: ['list', 'save', 'createMany', 'remove', 'order', 'addItems', 'updateItem', 'sendToKitchen', 'move', 'cancel', 'pay', 'getKitchenPrinter', 'updateKitchenPrinter', 'printKitchenTest', 'rates', 'saveRate', 'removeRate', 'timer', 'startTimer', 'pauseTimer', 'resumeTimer', 'stopTimer'],
  settings: ['get', 'update'],
  cashbook: ['list', 'create', 'remove', 'review', 'summary'],
  sync: ['status', 'now', 'reloadFromServer'],
  bank: ['status', 'poke'],
  license: ['get', 'activate', 'login', 'logout', 'user', 'refresh', 'billing', 'renew', 'applyUnlock', 'useSoftLockToday', 'beginSale', 'endSale'],
  update: ['state', 'check', 'installNow'],
  data: ['exportExcel', 'backupDatabase', 'showInFolder'],
  printer: ['list', 'getSettings', 'updateSettings', 'printOrder', 'printTest', 'printMemberCard', 'printVouchers'],
  app: ['info'],
  returns: ['returnable', 'list', 'create'],
  support: ['info', 'report'],
  attendance: ['employees', 'punch', 'mine'],
  cupLabels: ['getSettings', 'updateSettings', 'preview', 'printTest', 'printOrder'],
  labels: ['getSettings', 'updateSettings', 'preview', 'print'],
  vouchers: ['list', 'save', 'issue', 'remove', 'check'],
  reports: ['sales', 'day'],
  ops: ['backupStatus', 'backupNow', 'openBackupFolder', 'exportLogs'],
  devices: ['getSettings', 'updateSettings', 'openDrawer', 'screens', 'openScreen', 'closeScreen', 'push', 'current', 'pair', 'list', 'rename', 'remove'],
} as const satisfies { [G in keyof PosApi]: readonly (keyof PosApi[G])[] };

// Lỗi biên dịch ở đây nghĩa là PosApi có hàm chưa được liệt kê trong IPC_CHANNELS.
type MissingChannel = {
  [G in keyof PosApi]: Exclude<keyof PosApi[G], (typeof IPC_CHANNELS)[G][number]>;
}[keyof PosApi];
const _allChannelsListed: [MissingChannel] extends [never] ? true : MissingChannel = true;
void _allChannelsListed;

/** Main luôn trả về dạng này để renderer nhận được thông báo lỗi gọn (không kèm stack của Electron). */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };
