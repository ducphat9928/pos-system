/** Kiểu dữ liệu trả về từ backend /admin (khớp SELECT trong apps/backend/src/modules). */
import type { DeviceKind, HardwareQuote, ShopScale, ShopType } from '@pos/shared-types';

export type TenantStatus = 'lead' | 'trial' | 'active' | 'overdue_grace' | 'soft_locked' | 'suspended' | 'archived' | 'cancelled';

export interface Tenant {
  id: string;
  code: string;
  name: string;
  ownerName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  province: string | null;
  status: TenantStatus;
  assignedTechId: string | null;
  /** normal: máy POS phải lên mạng ít nhất 7 ngày/lần; market (chợ / ít mạng): 30 ngày, chỉ khi đã trả tiền. */
  offlineMode: 'normal' | 'market';
  note: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  subscriptionId: string | null;
  planCode: string | null;
  planName: string | null;
  billingCycle: 'monthly' | 'semiannual' | 'yearly' | null;
  periodEnd: string | null;
  posCount: number;
  /** Loại hình + quy mô (packages/shared-types/src/shop-types.ts). */
  shopType: ShopType;
  shopScale: ShopScale;
  /** Gói đã chọn lúc tạo shop: dùng thử theo gói này + mặc định khi đăng ký. */
  preferredPlanId: string | null;
  preferredPlanCode: string | null;
  /** Báo giá khởi đầu (gói + thiết bị) đã báo khách. */
  hardwareQuote: HardwareQuote | null;
}

export interface PlanLimits {
  maxPosDevices: number;
  maxStaff: number;
  maxProducts: number | null;
}

export type PlanFeatureKey =
  | 'serialTracking'
  | 'batchExpiry'
  | 'cloudSync'
  | 'bankWebhook'
  | 'tts'
  | 'zaloOa'
  | 'tableMap'
  | 'kitchenPrint'
  | 'kds'
  | 'recipes'
  | 'commissions'
  | 'qrOrder'
  | 'payroll'
  | 'timeBilling'
  | 'reservations';

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  vertical: 'retail' | 'fnb';
  priceMonthly: number;
  priceSemiannual: number;
  priceYearly: number;
  limits: PlanLimits;
  features: Record<PlanFeatureKey, boolean>;
  isPublic: boolean;
  sortOrder: number;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'super_admin' | 'technician';
}

export const TENANT_STATUS: Record<TenantStatus, { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  lead: { label: 'Tiềm năng', tone: 'neutral' },
  trial: { label: 'Dùng thử', tone: 'primary' },
  active: { label: 'Đang dùng', tone: 'success' },
  overdue_grace: { label: 'Ân hạn', tone: 'warning' },
  soft_locked: { label: 'Khoá mềm', tone: 'warning' },
  suspended: { label: 'Tạm khoá', tone: 'danger' },
  archived: { label: 'Lưu trữ', tone: 'neutral' },
  cancelled: { label: 'Đã nghỉ', tone: 'neutral' },
};

export const FEATURE_LABEL: Record<PlanFeatureKey, string> = {
  serialTracking: 'Quản lý Serial / IMEI',
  batchExpiry: 'Lô / hạn dùng',
  cloudSync: 'Đồng bộ cloud',
  bankWebhook: 'Tự xác nhận chuyển khoản',
  tts: 'Loa đọc tiền',
  zaloOa: 'Zalo OA',
  tableMap: 'Sơ đồ bàn / phòng',
  kitchenPrint: 'In phiếu bếp / bar',
  kds: 'Màn hình bếp (KDS)',
  recipes: 'Định lượng nguyên liệu',
  commissions: 'Hoa hồng thợ / KTV',
  qrOrder: 'Khách quét QR gọi món tại bàn',
  payroll: 'Chấm công & tính lương nhân viên',
  timeBilling: 'Tính tiền theo giờ (karaoke, bida…)',
  reservations: 'Đặt chỗ / lịch hẹn, tiền cọc',
};

export interface PosInstallation {
  id: string;
  deviceId: string;
  /** Số máy trong shop (01–99), có trong mã đơn HD…. */
  terminalNo: number;
  machineName: string | null;
  appVersion: string | null;
  os: string | null;
  activatedAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface ActivationCodeInfo {
  id: string;
  hint: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  usedBy: string | null;
}

export type InvoiceStatus = 'open' | 'paid' | 'void';

export interface Invoice {
  id: string;
  code: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  status: InvoiceStatus;
  source: 'admin' | 'auto' | 'pos';
  subtotal: number;
  discount: number;
  total: number;
  paidAmount: number;
  dueDate: string;
  paidAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface InvoiceDetail extends Invoice {
  items: { id: string; type: string; description: string; qty: number; unitPrice: number; amount: number }[];
  payments: { id: string; method: 'vietqr' | 'cash' | 'bank_manual'; amount: number; receivedAt: string; note: string | null; recordedBy: string | null; bankTxnId: string | null }[];
  /** Có khi hoá đơn đang mở và đã cấu hình tài khoản nhận cước. */
  payment: { bankBin: string; accountNo: string; accountName: string; amount: number; description: string } | null;
}

export interface BankTransaction {
  id: string;
  provider: string;
  txnId: string;
  amount: number;
  description: string;
  accountNumber: string | null;
  transactedAt: string;
  matchedType: 'invoice' | 'pos_order' | 'none' | 'ignored';
  matchedId: string | null;
}

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; tone: 'warning' | 'success' | 'neutral' }> = {
  open: { label: 'Chờ thanh toán', tone: 'warning' },
  paid: { label: 'Đã thanh toán', tone: 'success' },
  void: { label: 'Đã huỷ', tone: 'neutral' },
};

export const INVOICE_SOURCE = { admin: 'Admin tạo', auto: 'Tự động gia hạn', pos: 'Shop bấm gia hạn' } as const;

export const PAYMENT_METHOD = { vietqr: 'Chuyển khoản (tự động)', cash: 'Tiền mặt', bank_manual: 'Chuyển khoản (ghi tay)' } as const;

export const CYCLE_LABEL = { monthly: 'Tháng', semiannual: '6 tháng', yearly: 'Năm' } as const;

/** Webhook ngân hàng của shop (bước F) — key chỉ thấy một lần lúc cấp. */
/** Nguồn nhận tiền vào: SePay (webhook) / máy Android của shop đọc thông báo app MB. */
export type ShopBankSource = 'sepay' | 'android_notify';
export const BANK_SOURCE: Record<ShopBankSource, string> = { sepay: 'SePay', android_notify: 'Máy Android (MB)' };

export interface ShopBankWebhook {
  configured: boolean;
  provider: ShopBankSource | null;
  keyHint: string | null;
  createdAt: string | null;
  lastEventAt: string | null;
}

/** Thu phí kết nối ngân hàng + loa đọc tiền: trọn gói tháng / theo lượt tiền vào, trả sau cuối tháng. */
export type BankBillingMode = 'monthly' | 'per_use';
export const BANK_BILLING_MODE: Record<BankBillingMode, string> = { monthly: 'Theo tháng', per_use: 'Theo lượt' };

export interface ShopBankBilling {
  /** null = chưa thu phí */
  mode: BankBillingMode | null;
  monthlyFee: number;
  perUseFee: number;
  nextMode: BankBillingMode | null;
  /** YYYY-MM-01 — tháng bắt đầu áp nextMode */
  nextFrom: string | null;
  /** YYYY-MM-01 — tháng hiện tại */
  month: string;
  uses: number;
  estimate: number;
}

export interface ShopBankEvent {
  id: number;
  amount: number;
  description: string;
  orderCode: string | null;
  transactedAt: string;
}

// ---------- Thiết bị phần cứng (bước G) ----------

/** Trùng DeviceKind (shared-types) — 3 loại cuối là vật tư bán theo số lượng. */
export type DeviceType = DeviceKind;
export type DeviceStatus = 'in_stock' | 'installed' | 'repairing' | 'returned' | 'retired';

export const DEVICE_TYPE: Record<DeviceType, string> = {
  printer_k80: 'Máy in bill K80',
  printer_label: 'Máy in tem',
  scanner: 'Máy quét mã vạch',
  cash_drawer: 'Két tiền',
  pos_pc: 'Máy POS / PC',
  display: 'Màn hình phụ',
  iot: 'Loa / IoT',
  other: 'Thiết bị khác',
  paper: 'Giấy in nhiệt',
  label_paper: 'Giấy in tem / decal',
  accessory: 'Phụ kiện',
};

/** Loại mặc định bán theo số lượng (vật tư) khi thêm mặt hàng. */
export const SUPPLY_TYPES: DeviceType[] = ['paper', 'label_paper', 'accessory'];

export const DEVICE_STATUS: Record<DeviceStatus, { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  in_stock: { label: 'Trong kho', tone: 'primary' },
  installed: { label: 'Đang dùng tại shop', tone: 'success' },
  repairing: { label: 'Đang bảo hành', tone: 'warning' },
  returned: { label: 'Trả nhà phân phối', tone: 'neutral' },
  retired: { label: 'Thanh lý', tone: 'neutral' },
};

export const DEVICE_EVENT: Record<string, string> = {
  stocked: 'Nhập kho',
  sold: 'Bán cho shop',
  warranty_in: 'Nhận bảo hành',
  warranty_out: 'Trả máy bảo hành',
  loaned: 'Cho shop mượn',
  loan_returned: 'Thu hồi máy mượn',
  returned: 'Trả nhà phân phối',
  retired: 'Thanh lý',
  note: 'Ghi chú',
  photo: 'Ảnh',
};

export interface DeviceModel {
  id: string;
  type: DeviceType;
  brand: string;
  model: string;
  costPrice: number;
  salePrice: number;
  warrantyMonths: number;
  isActive: boolean;
  /** Tồn kho: số máy trong kho (serial) hoặc số lượng vật tư (quantity). */
  inStock: number;
  /** serial: máy có serial; quantity: vật tư tính theo số lượng (giấy in, tem, phụ kiện). */
  tracking: 'serial' | 'quantity';
  unit: string;
  /** Tên file ảnh — xem qua /api/device-models/image/<file>. */
  image: string | null;
  description: string | null;
}

export interface SupplyMove {
  id: string;
  kind: 'stock_in' | 'sale' | 'adjust';
  qty: number;
  unitPrice: number;
  note: string | null;
  createdAt: string;
  modelId: string;
  brand: string;
  model: string;
  unit: string;
  image: string | null;
  tenantId: string | null;
  tenantName: string | null;
  invoiceId: string | null;
  invoiceCode: string | null;
  actorName: string | null;
}

export interface Device {
  id: string;
  serial: string;
  status: DeviceStatus;
  ownership: 'stock' | 'sold' | 'loan';
  tenantId: string | null;
  tenantName: string | null;
  tenantCode: string | null;
  modelId: string;
  type: DeviceType;
  brand: string;
  model: string;
  costPrice: number;
  soldPrice: number | null;
  invoiceId: string | null;
  invoiceCode: string | null;
  invoiceStatus: InvoiceStatus | null;
  soldAt: string | null;
  warrantyUntil: string | null;
  repairSince: string | null;
  loanForId: string | null;
  loanForSerial: string | null;
  loanDeviceId: string | null;
  loanDeviceSerial: string | null;
  note: string | null;
  updatedAt: string;
}

export interface DeviceEvent {
  id: string;
  type: string;
  note: string | null;
  data: Record<string, unknown>;
  /** Tên file ảnh (xem qua /api/devices/:id/photos/:file). */
  photos: string[];
  createdAt: string;
  tenantName: string | null;
  actorName: string | null;
}

export interface DeviceDetail extends Device {
  events: DeviceEvent[];
}

/** Dữ liệu máy POS đồng bộ lên cloud + lưu trữ lạnh (bước H). */
export interface CloudData {
  entities: { entity: string; count: number }[];
  total: number;
  lastReceivedAt: string | null;
  archives: { id: string; rowCount: number; rawBytes: number; gzBytes: number; createdAt: string; expiresAt: string; restoredAt: string | null }[];
}

/** Tài khoản cổng chủ shop (/portal). */
export interface OwnerAccount {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

/** GET /admin/overview */
/** Một ô số liệu biểu đồ: tháng (YYYY-MM) × gói (null = không thuộc gói nào). */
export interface OverviewTrendPoint {
  month: string;
  planId: string | null;
  value: number;
}

export interface Overview {
  /** Mọi gói (theo thứ tự hiển thị) — làm bộ lọc và giữ màu cố định cho từng gói. */
  plans: { id: string; code: string; name: string }[];
  /** Mã gói đang lọc, null = tất cả. */
  plan: string | null;
  mrr: number;
  mrrByPlan: { planId: string; mrr: number; tenants: number }[];
  /** Phần MRR của shop đang ân hạn / khoá mềm. */
  mrrAtRisk: number;
  payingTenants: number;
  tenantsByStatus: Partial<Record<TenantStatus, number>>;
  revenue: { thisMonth: number; lastMonth: number; newTenants: number };
  openInvoices: { count: number; amount: number; overdue: number };
  expiring: {
    tenantId: string;
    code: string;
    name: string;
    phone: string | null;
    tenantStatus: TenantStatus;
    planName: string;
    subscriptionStatus: 'trial' | 'active';
    billingCycle: keyof typeof CYCLE_LABEL;
    price: number;
    periodEnd: string;
    hasOpenInvoice: boolean;
  }[];
  alerts: { failedMessages: number; repairOverdue: number; warrantySoon: number };
  /** 12 tháng gần nhất, tháng cuối là tháng này. */
  trend: { months: string[]; revenue: OverviewTrendPoint[]; newTenants: OverviewTrendPoint[] };
}

/** GET /admin/users */
export interface AdminAccount {
  id: string;
  email: string;
  name: string;
  role: AdminUser['role'];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

// ---------- Khách đăng ký từ trang giới thiệu (backend modules/leads.ts) ----------

export type LeadStatus = 'new' | 'contacted' | 'waiting' | 'won' | 'lost';
export type LeadNeed = 'trial' | 'quote' | 'consult';

export const LEAD_STATUS: Record<LeadStatus, { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  new: { label: 'Mới', tone: 'danger' },
  contacted: { label: 'Đã tư vấn', tone: 'primary' },
  waiting: { label: 'Chờ chốt', tone: 'warning' },
  won: { label: 'Đã chốt', tone: 'success' },
  lost: { label: 'Không chốt', tone: 'neutral' },
};

export const LEAD_NEED: Record<LeadNeed, string> = {
  trial: 'Dùng thử',
  quote: 'Báo giá thiết bị',
  consult: 'Tư vấn',
};

export interface Lead {
  id: string;
  name: string;
  phone: string;
  shopName: string | null;
  address: string | null;
  shopType: string | null;
  need: LeadNeed;
  message: string | null;
  source: string | null;
  status: LeadStatus;
  adminNote: string | null;
  tenantId: string | null;
  tenantName: string | null;
  tenantCode: string | null;
  createdAt: string;
  updatedAt: string;
  /** Số lần khác cùng SĐT đã gửi. */
  otherCount: number;
}

export interface LeadDetail extends Lead {
  events: { id: string; fromStatus: LeadStatus | null; toStatus: LeadStatus | null; note: string | null; createdAt: string; actorName: string | null }[];
  others: { id: string; need: LeadNeed; status: LeadStatus; shopName: string | null; createdAt: string }[];
}

// ---------- Sự cố (backend modules/incidents.ts) ----------

export interface AdminIncident {
  id: string;
  code: string;
  tenantId: string | null;
  tenantName: string | null;
  tenantCode: string | null;
  source: 'portal' | 'desktop' | 'mobile';
  category: import('@pos/shared-types').IncidentCategory;
  severity: import('@pos/shared-types').IncidentSeverity;
  description: string;
  contactName: string | null;
  contactPhone: string | null;
  context: Record<string, unknown>;
  status: import('@pos/shared-types').IncidentStatus;
  assignedTo: string | null;
  assignedName: string | null;
  adminNote: string | null;
  resolvedAt: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminIncidentDetail extends AdminIncident {
  events: { id: string; fromStatus: string | null; toStatus: string | null; note: string | null; public: boolean; createdAt: string; actorName: string | null }[];
  admins: { id: string; name: string }[];
}

export const INCIDENT_SOURCE = { portal: 'Cổng chủ shop', desktop: 'Máy bán hàng', mobile: 'Điện thoại' } as const;
