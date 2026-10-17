/**
 * Chấm công & tính lương (gói có tính năng payroll) — hàm thuần, backend tính, web hiển thị.
 * Quy ước công: một ngày làm từ HALF_DAY_HOURS giờ trở lên = 1 công, ít hơn = 0,5 công (tối đa 1 công / ngày).
 * Giờ làm của shop (chủ shop đặt): ca thường chỉ tính phần nằm trong khung giờ đó (đến sớm / về muộn không tính);
 * làm thêm giờ do chủ shop nhập thành ca Tăng ca (OT) — tính đủ thời gian, trả riêng theo % OT.
 */

export type PayType = 'monthly' | 'daily' | 'hourly';
export type AdjustmentKind = 'bonus' | 'deduction' | 'advance';
/** regular: ca thường (tính trong giờ làm của shop); overtime: tăng ca, tính đủ thời gian. */
export type ShiftKind = 'regular' | 'overtime';

export const SHIFT_KIND_LABEL: Record<ShiftKind, string> = {
  regular: 'Công thường',
  overtime: 'Tăng ca (OT)',
};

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
/** Chưa đặt giờ làm của shop: 1 công = 8 giờ (để quy giờ tăng ca ra tiền với lương tháng / ngày). */
export const DEFAULT_DAY_MINUTES = 8 * 60;

/** Giờ làm của shop, 'HH:mm' theo giờ Việt Nam. end ≤ start = qua đêm (vd 18:00–02:00). */
export interface WorkHours {
  start: string;
  end: string;
}

export const isHm = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const hmMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Số phút của khung giờ làm (1 công). */
export function workDayMinutes(hours: WorkHours | null): number {
  if (!hours) return DEFAULT_DAY_MINUTES;
  const d = hmMinutes(hours.end) - hmMinutes(hours.start);
  return d > 0 ? d : d + 24 * 60;
}

const VN_OFFSET = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Số phút được tính công của một ca đã ra ca. Ca thường: phần giao với khung giờ làm của shop
 * (xét cả khung của hôm trước — ca qua đêm), chưa đặt giờ làm thì tính đủ. Tăng ca: tính đủ.
 */
export function countedMinutes(checkIn: Date | string, checkOut: Date | string, kind: ShiftKind, hours: WorkHours | null): number {
  const a = new Date(checkIn).getTime();
  const b = new Date(checkOut).getTime();
  if (b <= a) return 0;
  if (kind === 'overtime' || !hours) return Math.round((b - a) / 60_000);
  // Nửa đêm (giờ Việt Nam) của ngày vào ca, tính theo UTC
  const midnight = Math.floor((a + VN_OFFSET) / DAY_MS) * DAY_MS - VN_OFFSET;
  const len = workDayMinutes(hours) * 60_000;
  let ms = 0;
  for (const d of [midnight - DAY_MS, midnight, midnight + DAY_MS]) {
    const ws = d + hmMinutes(hours.start) * 60_000;
    ms += Math.max(0, Math.min(b, ws + len) - Math.max(a, ws));
  }
  return Math.round(ms / 60_000);
}

/** Thứ trong tuần theo getDay(): 0 = Chủ nhật … 6 = Thứ 7 (nhãn: WEEKDAY_LABEL ở time-billing). */
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** Thứ của ngày 'YYYY-MM-DD'. */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** Ngày (giờ Việt Nam) 'YYYY-MM-DD' của một thời điểm. */
export const vnDay = (at: Date | string) => new Date(new Date(at).getTime() + VN_OFFSET).toISOString().slice(0, 10);

/**
 * excused: trễ trong số phút cho phép → tính như đúng giờ; pending: chờ chủ shop duyệt;
 * approved: được duyệt → tính như đúng giờ; rejected: không duyệt → tính từ giờ vào ca thực tế.
 */
export type LateStatus = 'excused' | 'pending' | 'approved' | 'rejected';

export const LATE_STATUS_LABEL: Record<LateStatus, string> = {
  excused: 'Trễ trong mức cho phép',
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Không duyệt',
};

/** Lịch làm của shop dùng để tính công. */
export interface WorkSchedule {
  hours: WorkHours | null;
  /** Ngày làm cố định trong tuần (thứ theo getDay()); ca thường ngày khác = tăng ca. */
  workDays: number[];
}

/**
 * Vào ca lúc `at` trễ bao nhiêu phút so với giờ bắt đầu của khung giờ làm đang diễn ra
 * (0 = không trễ, chưa đặt giờ làm, ngày nghỉ hoặc ngoài giờ làm).
 */
export function lateMinutesAt(at: Date | string, s: WorkSchedule): number {
  if (!s.hours) return 0;
  const t = new Date(at).getTime();
  const midnight = Math.floor((t + VN_OFFSET) / DAY_MS) * DAY_MS - VN_OFFSET;
  const len = workDayMinutes(s.hours) * 60_000;
  for (const d of [midnight - DAY_MS, midnight]) {
    const ws = d + hmMinutes(s.hours.start) * 60_000;
    if (t > ws && t < ws + len) return s.workDays.includes(new Date(d + VN_OFFSET).getUTCDay()) ? Math.floor((t - ws) / 60_000) : 0;
  }
  return 0;
}

export interface ShiftRecord {
  checkIn: Date | string;
  checkOut: Date | string | null;
  kind: ShiftKind;
  lateMinutes: number | null;
  lateStatus: LateStatus | null;
}

/**
 * Công thực tính của một ca: ca thường vào ngày nghỉ → tăng ca; đi trễ được duyệt (hoặc trong mức cho phép)
 * → tính từ giờ bắt đầu; không duyệt / chờ duyệt → tính từ giờ vào ca thực tế. minutes = null khi chưa ra ca.
 */
export function shiftWork(r: ShiftRecord, s: WorkSchedule): { kind: ShiftKind; offDay: boolean; minutes: number | null } {
  const offDay = !s.workDays.includes(weekdayOf(vnDay(r.checkIn)));
  const kind: ShiftKind = r.kind === 'regular' && offDay ? 'overtime' : r.kind;
  if (!r.checkOut) return { kind, offDay, minutes: null };
  const excused = r.lateMinutes && (r.lateStatus === 'excused' || r.lateStatus === 'approved');
  const from = excused ? new Date(new Date(r.checkIn).getTime() - r.lateMinutes! * 60_000) : r.checkIn;
  return { kind, offDay, minutes: countedMinutes(from, r.checkOut, kind, s.hours) };
}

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

/** Cách quy tăng ca ra tiền: số phút của 1 công (giờ làm của shop) và % lương OT (100 = bằng giờ thường). */
export interface OvertimeConfig {
  dayMinutes: number;
  percent: number;
}

/** Một ca đã ra ca: ngày (giờ Việt Nam, YYYY-MM-DD) + số phút được tính. */
export interface WorkedShift {
  day: string;
  minutes: number;
  /** Mặc định 'regular'. */
  kind?: ShiftKind;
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
  /** Giờ tăng ca (2 số lẻ) — phiếu lương chốt trước khi có tăng ca không có trường này. */
  otHours?: number;
  /** Tiền tăng ca. */
  otPay?: number;
  allowance: number;
  bonus: number;
  deduction: number;
  advance: number;
  /** Thực lĩnh = basePay + otPay + allowance + bonus − deduction − advance (có thể âm nếu ứng quá). */
  total: number;
}

/** Công của một ngày theo tổng phút làm. */
export function dayUnits(minutes: number): number {
  if (minutes <= 0) return 0;
  return minutes >= HALF_DAY_HOURS * 60 ? 1 : 0.5;
}

export function computePay(
  cfg: PayConfig,
  shifts: WorkedShift[],
  adj: { bonus?: number; deduction?: number; advance?: number } = {},
  ot: OvertimeConfig = { dayMinutes: DEFAULT_DAY_MINUTES, percent: 100 },
): PayResult {
  const byDay = new Map<string, number>();
  let otMinutes = 0;
  for (const s of shifts) {
    if (s.minutes <= 0) continue;
    if (s.kind === 'overtime') otMinutes += s.minutes;
    else byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.minutes);
  }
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
  // Đơn giá 1 phút thường: giờ → rate / 60; ngày → rate / phút 1 công; tháng → (lương / công chuẩn) / phút 1 công
  const perMinute =
    cfg.payType === 'hourly' ? cfg.rate / 60 : (cfg.payType === 'daily' ? cfg.rate : cfg.baseSalary / cfg.standardDays) / ot.dayMinutes;
  const otPay = Math.round((perMinute * otMinutes * ot.percent) / 100);
  const allowance = byDay.size > 0 || otMinutes > 0 ? cfg.allowance : 0;
  const bonus = adj.bonus ?? 0;
  const deduction = adj.deduction ?? 0;
  const advance = adj.advance ?? 0;
  return {
    daysWorked: byDay.size,
    workUnits,
    hours,
    basePay,
    otHours: Math.round((otMinutes / 60) * 100) / 100,
    otPay,
    allowance,
    bonus,
    deduction,
    advance,
    total: basePay + otPay + allowance + bonus - deduction - advance,
  };
}

/** 'YYYY-MM' hợp lệ. */
export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
