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

export const CYCLE_LABEL = { monthly: 'Tháng', semiannual: '6 tháng', yearly: 'Năm' } as const;
