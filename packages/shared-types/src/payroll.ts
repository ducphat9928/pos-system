/**
 * Chấm công & tính lương (gói có tính năng payroll) — hàm thuần, backend tính, web hiển thị.
 * Quy ước công: một ngày làm từ HALF_DAY_HOURS giờ trở lên = 1 công, ít hơn = 0,5 công (tối đa 1 công / ngày).
 */

export type PayType = 'monthly' | 'daily' | 'hourly';
export type AdjustmentKind = 'bonus' | 'deduction' | 'advance';

export const PAY_TYPE_LABEL: Record<PayType, string> = {
  monthly: 'Lương tháng (theo công)',
  daily: 'Lương ngày',
  hourly: 'Lương giờ',
};

export const ADJUSTMENT_LABEL: Record<AdjustmentKind, string> = {
  bonus: 'Thưởng',
  deduction: 'Phạt / khấu trừ',
  advance: 'Ứng lương',
};

/** Đủ số giờ này trong ngày = 1 công; ít hơn = nửa công. */
export const HALF_DAY_HOURS = 4;

export interface PayConfig {
  payType: PayType;
  /** Lương tháng (monthly). */
  baseSalary: number;
  /** Đơn giá / công (daily) hoặc / giờ (hourly). */
  rate: number;
  /** Phụ cấp / tháng — chỉ tính khi có đi làm. */
  allowance: number;
  /** Số công chuẩn của tháng (monthly), vd 26. */
  standardDays: number;
}

/** Một ca đã ra ca: ngày (giờ Việt Nam, YYYY-MM-DD) + số phút làm. */
export interface WorkedShift {
  day: string;
  minutes: number;
}

export interface PayResult {
  /** Số ngày có đi làm. */
  daysWorked: number;
  /** Tổng công (0,5 / 1 mỗi ngày). */
  workUnits: number;
  /** Tổng giờ làm (2 số lẻ). */
  hours: number;
  /** Lương theo công / ngày / giờ (chưa phụ cấp, thưởng, phạt). */
  basePay: number;
  allowance: number;
  bonus: number;
  deduction: number;
  advance: number;
  /** Thực lĩnh = basePay + allowance + bonus − deduction − advance (có thể âm nếu ứng quá). */
  total: number;
}

/** Công của một ngày theo tổng phút làm. */
export function dayUnits(minutes: number): number {
  if (minutes <= 0) return 0;
  return minutes >= HALF_DAY_HOURS * 60 ? 1 : 0.5;
}

export function computePay(cfg: PayConfig, shifts: WorkedShift[], adj: { bonus?: number; deduction?: number; advance?: number } = {}): PayResult {
  const byDay = new Map<string, number>();
  for (const s of shifts) if (s.minutes > 0) byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.minutes);
  const minutes = [...byDay.values()].reduce((a, b) => a + b, 0);
  const workUnits = [...byDay.values()].reduce((a, m) => a + dayUnits(m), 0);
  const hours = Math.round((minutes / 60) * 100) / 100;
  const basePay = Math.round(
    cfg.payType === 'monthly'
      ? (cfg.baseSalary * workUnits) / cfg.standardDays
      : cfg.payType === 'daily'
        ? cfg.rate * workUnits
        : (cfg.rate * minutes) / 60,
  );
  const allowance = byDay.size > 0 ? cfg.allowance : 0;
  const bonus = adj.bonus ?? 0;
  const deduction = adj.deduction ?? 0;
  const advance = adj.advance ?? 0;
  return {
    daysWorked: byDay.size,
    workUnits,
    hours,
    basePay,
    allowance,
    bonus,
    deduction,
    advance,
    total: basePay + allowance + bonus - deduction - advance,
  };
}

/** 'YYYY-MM' hợp lệ. */
export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
