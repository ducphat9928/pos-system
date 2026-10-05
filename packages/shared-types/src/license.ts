import type { ID, ISODateString } from './common.js';
import type { ShopType } from './shop-types.js';

/** Trạng thái shop ở backend (ADMIN_PLAN mục 5.2). */
export type TenantStatus = 'lead' | 'trial' | 'active' | 'overdue_grace' | 'soft_locked' | 'suspended' | 'archived' | 'cancelled';

export interface PlanLimits {
  maxPosDevices: number;
  maxStaff: number;
  /** null = không giới hạn. */
  maxProducts: number | null;
}

export interface PlanFeatures {
  serialTracking: boolean;
  batchExpiry: boolean;
  cloudSync: boolean;
  bankWebhook: boolean;
  tts: boolean;
  zaloOa: boolean;
  tableMap: boolean;
  kitchenPrint: boolean;
  kds: boolean;
  recipes: boolean;
  commissions: boolean;
  /** Khách quét mã QR tại bàn để gọi món (bước I1+). */
  qrOrder: boolean;
  /** Quản lý nhân viên: chấm công (PIN trên máy bán hàng) + tính lương ở Cổng chủ shop. */
  payroll: boolean;
  /** Tính tiền theo giờ cho bàn / phòng (karaoke, bida, phòng game, spa). */
  timeBilling: boolean;
  /** Đặt chỗ / lịch hẹn: giữ bàn / phòng / ghế, nhân viên làm, tiền cọc. */
  reservations: boolean;
}

/**
 * Nội dung license token (JWS ký Ed25519, header alg "EdDSA").
 * Desktop tự kiểm chữ ký bằng public key nhúng trong app → dùng được khi offline.
 * Không có `exp`: hết hạn tính theo `periodEnd` (ADMIN_PLAN mục 5.2), app vẫn mở được để xem dữ liệu.
 */
export interface LicenseClaims {
  iss: 'pos-backend';
  aud: 'pos-desktop';
  /** id bản ghi pos_installations */
  sub: ID;
  iat: number;
  /** shopType: loại hình cửa hàng (shop-types.ts) — license cũ không có = 'other'. */
  tenant: { id: ID; code: string; name: string; status: TenantStatus; shopType?: ShopType };
  /** device_id của máy desktop (bảng settings) — token chỉ dùng được trên đúng máy này. */
  deviceId: ID;
  /** Số máy POS trong shop (1–99), ghép vào mã đơn. License cũ (trước migration 007) không có. */
  terminalNo?: number;
  plan: { code: string; name: string; billingCycle: 'monthly' | 'semiannual' | 'yearly'; isTrial: boolean } | null;
  /** Hết kỳ đã trả tiền / hết dùng thử. null = chưa có gói. */
  periodEnd: ISODateString | null;
  /**
   * Mốc tính các giai đoạn khoá = periodEnd đã lùi qua kỳ nghỉ Tết/lễ (nếu có).
   * Desktop dùng mốc này cho licensePhase, còn periodEnd để hiển thị.
   */
  lockFrom: ISODateString | null;
  features: PlanFeatures;
  limits: PlanLimits;
  /**
   * Máy phải lên mạng làm mới license ít nhất mỗi N ngày (tính từ `iat` — giờ máy chủ ký), quá thì khoá bán hàng
   * đến khi có mạng. Chặn máy cố tình offline để né thu hồi / khoá từ Admin. License cũ không có = không giới hạn.
   */
  maxOfflineDays?: number;
}

/** Chế độ mạng của cửa hàng (Admin chọn): số ngày tối đa được dùng không cần kết nối. */
export type OfflineMode = 'normal' | 'market';
export const OFFLINE_DAYS: Record<OfflineMode, number> = { normal: 7, market: 30 };
/** Còn ≤ N ngày là nhắc "kết nối Internet để xác thực". */
export const OFFLINE_WARN_DAYS = 2;

/**
 * Mã mở khoá khẩn cấp (JWS EdDSA, header typ "pos-unlock", hết hạn sau 72 giờ).
 * Admin gửi qua Zalo khi shop mất mạng / ngân hàng lỗi đúng lúc bị khoá; desktop kiểm offline.
 */
export interface UnlockClaims {
  iss: 'pos-backend';
  aud: 'pos-desktop';
  tenantId: ID;
  iat: number;
  exp: number;
}

export interface ActivateRequest {
  code: string;
  deviceId: ID;
  machineName?: string;
  appVersion?: string;
  os?: string;
}

export interface LicenseResponse {
  token: string;
  claims: LicenseClaims;
}
