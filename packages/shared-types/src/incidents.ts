/** Báo cáo sự cố (backend modules/incidents.ts) — nhãn dùng chung cổng chủ shop, Admin, app bán hàng. */

export type IncidentCategory = 'printer' | 'payment' | 'sync' | 'app' | 'device' | 'billing' | 'other';
export type IncidentSeverity = 'low' | 'normal' | 'urgent';
export type IncidentStatus = 'new' | 'in_progress' | 'resolved' | 'closed';

export const INCIDENT_CATEGORY: Record<IncidentCategory, string> = {
  printer: 'Máy in / in bill',
  payment: 'Thanh toán / VietQR / tiền về',
  sync: 'Đồng bộ dữ liệu',
  app: 'Phần mềm báo lỗi / treo',
  device: 'Thiết bị (máy POS, két, máy quét…)',
  billing: 'Gói cước / hoá đơn',
  other: 'Khác',
};

export const INCIDENT_SEVERITY: Record<IncidentSeverity, string> = {
  low: 'Không gấp',
  normal: 'Bình thường',
  urgent: 'Khẩn cấp — đang không bán được',
};

export const INCIDENT_STATUS: Record<IncidentStatus, { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  new: { label: 'Mới', tone: 'danger' },
  in_progress: { label: 'Đang xử lý', tone: 'warning' },
  resolved: { label: 'Đã xử lý', tone: 'success' },
  closed: { label: 'Đã đóng', tone: 'neutral' },
};
