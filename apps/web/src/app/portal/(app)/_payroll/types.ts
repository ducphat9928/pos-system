import type { AdjustmentKind, LateStatus, PayResult, PayType, ShiftKind, WorkHours } from '@pos/shared-types';

/** Kiểu dữ liệu chấm công & lương trả về từ backend /portal (modules/payroll.ts). */

export interface PayrollStatus {
  enabled: boolean;
  maxStaff: number;
  activeEmployees: number;
}

export interface PayrollSettings {
  /** Giờ làm của shop — null = chưa đặt (ca thường tính đủ thời gian). */
  hours: WorkHours | null;
  /** Ngày làm cố định (thứ theo getDay(): 0 = CN); ca thường ngày khác = tăng ca. */
  workDays: number[];
  /** Vào trễ trong số phút này vẫn tính đúng giờ. */
  lateGraceMinutes: number;
  /** % lương tăng ca so với giờ thường. */
  otPercent: number;
}

export interface Employee {
  id: string;
  name: string;
  phone: string | null;
  position: string | null;
  userId: string | null;
  userEmail: string | null;
  payType: PayType;
  baseSalary: number;
  rate: number;
  allowance: number;
  standardDays: number;
  hasPin: boolean;
  startDate: string | null;
  isActive: boolean;
  note: string | null;
}

export interface Shift {
  id: string;
  employeeId: string;
  employeeName: string;
  checkIn: string;
  checkOut: string | null;
  /** Ngày làm (giờ Việt Nam) YYYY-MM-DD. */
  day: string;
  /** Số phút được tính công (ca thường: trong giờ làm của shop). */
  minutes: number | null;
  /** Số phút thực tế vào → ra. */
  actualMinutes: number | null;
  kind: ShiftKind;
  /** Loại thực tính — ca thường vào ngày nghỉ = tăng ca. */
  countedAs: ShiftKind;
  offDay: boolean;
  lateMinutes: number | null;
  lateReason: string | null;
  lateStatus: LateStatus | null;
  source: 'pos' | 'manual';
  deviceName: string | null;
  note: string | null;
}

export interface PayrollRow {
  employeeId: string;
  name: string;
  position: string | null;
  payType: PayType;
  pay: PayResult;
  openShifts: number;
  adjustments: { id: string; kind: AdjustmentKind; amount: number; note: string | null; createdAt: string }[];
  payslip: { id: string; status: 'closed' | 'paid'; closedAt: string; paidAt: string | null } | null;
}

/** Tháng hiện tại theo giờ Việt Nam, dạng YYYY-MM. */
export function currentMonth(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
}

export const monthLabel = (m: string) => `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`;

/** 2.5 → '2,5' (tự định dạng — giống nhau ở server và trình duyệt). */
export const viNum = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export const hm = (minutes: number) => `${Math.floor(minutes / 60)}g${String(minutes % 60).padStart(2, '0')}`;
