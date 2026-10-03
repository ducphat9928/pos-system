/** Kiểu dữ liệu trả về từ backend /admin (khớp SELECT trong apps/backend/src/modules). */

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
  | 'commissions';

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
};

export interface PosInstallation {
  id: string;
  deviceId: string;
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
export interface ShopBankWebhook {
  configured: boolean;
  provider: string | null;
  keyHint: string | null;
  createdAt: string | null;
  lastEventAt: string | null;
}

export interface ShopBankEvent {
  id: number;
  amount: number;
  description: string;
  orderCode: string | null;
  transactedAt: string;
}
