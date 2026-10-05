import type { ID, ISODateString, SyncMeta, VND } from './common.js';

/**
 * Tính tiền theo giờ (karaoke, bida, phòng game, phòng spa…) — bảng giá gắn vào bàn / phòng,
 * phiên tính giờ gắn vào đơn đang mở của bàn. Hàm tính tiền dùng chung desktop + app điện thoại.
 */

/** Khung giờ có giá riêng, vd tối 18:00–24:00 hoặc cuối tuần. Khung đầu tiên khớp được dùng. */
export interface TimeWindow {
  /** Ngày áp dụng: 0 = Chủ nhật … 6 = Thứ bảy. Rỗng = mọi ngày. */
  days: number[];
  /** "HH:MM" theo giờ máy; to ≤ from = qua nửa đêm (vd 22:00 → 02:00). "24:00" = hết ngày. */
  from: string;
  to: string;
  pricePerHour: VND;
}

export interface TimeRate extends SyncMeta {
  name: string;
  /** Sản phẩm dịch vụ (đơn vị "giờ") ghi vào dòng đơn — để doanh thu vào báo cáo theo sản phẩm. */
  productId: ID;
  /** Giá ngoài các khung giờ riêng. */
  pricePerHour: VND;
  /** Làm tròn lên theo block phút (1 = tính từng phút, 15, 30, 60…). */
  blockMinutes: number;
  /** Tính tối thiểu (phút), vd karaoke tính tối thiểu 60 phút. 0 = không. */
  minMinutes: number;
  windows: TimeWindow[];
  isActive: boolean;
}

export interface TimePause {
  from: ISODateString;
  /** null = đang tạm dừng. */
  to: ISODateString | null;
}

export interface TimeSession extends SyncMeta {
  orderId: ID;
  tableId: ID;
  rateId: ID;
  startedAt: ISODateString;
  /** null = đang chạy (hoặc đang tạm dừng). */
  endedAt: ISODateString | null;
  pauses: TimePause[];
  /** Tiền đã chốt khi dừng giờ; null = chưa dừng. */
  amount: VND | null;
  /** Dòng đơn chứa tiền giờ (khi đã dừng). */
  orderItemId: ID | null;
}

export interface TimeCharge {
  /** Số phút thực tế đã dùng (trừ lúc tạm dừng). */
  minutes: number;
  /** Số phút tính tiền (sau làm tròn block / tối thiểu). */
  billedMinutes: number;
  /** Làm tròn tới nghìn đồng. */
  amount: VND;
}

export type TimeRatePricing = Pick<TimeRate, 'pricePerHour' | 'blockMinutes' | 'minMinutes' | 'windows'>;

const MINUTE = 60_000;
/** Phiên dài quá mức này coi như quên dừng — chỉ tính tới đây (tránh vòng lặp dài). */
export const TIME_SESSION_MAX_MINUTES = 72 * 60;

const HHMM = /^([01]\d|2[0-4]):([0-5]\d)$/;

/** "18:30" → 1110 phút trong ngày; sai định dạng → null. */
export function parseHhmm(s: string): number | null {
  const m = HHMM.exec(s.trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v > 24 * 60 ? null : v;
}

function windowMatches(w: TimeWindow, at: Date): boolean {
  const from = parseHhmm(w.from);
  const to = parseHhmm(w.to);
  if (from === null || to === null) return false;
  const t = at.getHours() * 60 + at.getMinutes();
  if (to > from) return (w.days.length === 0 || w.days.includes(at.getDay())) && t >= from && t < to;
  // Qua nửa đêm: phần sau 0h thuộc ngày bắt đầu khung (thứ Bảy 22:00 → 02:00 Chủ nhật vẫn là khung thứ Bảy)
  if (t >= from) return w.days.length === 0 || w.days.includes(at.getDay());
  if (t < to) return w.days.length === 0 || w.days.includes((at.getDay() + 6) % 7);
  return false;
}

/** Giá/giờ tại một thời điểm. */
export function hourlyPriceAt(rate: TimeRatePricing, at: Date): VND {
  return rate.windows.find((w) => windowMatches(w, at))?.pricePerHour ?? rate.pricePerHour;
}

/** Các đoạn thời gian đang chạy (bỏ lúc tạm dừng), tính tới `end`. */
function activeSpans(startedAt: string, end: number, pauses: TimePause[]): [number, number][] {
  const spans: [number, number][] = [];
  let cur = Date.parse(startedAt);
  const sorted = [...pauses].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
  for (const p of sorted) {
    const from = Math.min(Math.max(Date.parse(p.from), cur), end);
    if (from > cur) spans.push([cur, from]);
    cur = Math.max(cur, p.to === null ? end : Math.min(Date.parse(p.to), end));
  }
  if (end > cur) spans.push([cur, end]);
  return spans;
}

/**
 * Tiền giờ của một phiên: từng phút tính theo giá của khung giờ phút đó; phần làm tròn thêm tính theo giá phút cuối.
 * Phút lẻ dưới 1 phút không tính (30 giây đầu miễn phí khi block = 1).
 */
export function computeTimeCharge(rate: TimeRatePricing, startedAt: string, endAt: string, pauses: TimePause[] = []): TimeCharge {
  const end = Date.parse(endAt);
  let budget = TIME_SESSION_MAX_MINUTES;
  let minutes = 0;
  let money = 0;
  let last = Date.parse(startedAt);
  for (const [a, b] of activeSpans(startedAt, end, pauses)) {
    const n = Math.min(Math.floor((b - a) / MINUTE), budget);
    for (let i = 0; i < n; i++) money += hourlyPriceAt(rate, new Date(a + i * MINUTE)) / 60;
    minutes += n;
    budget -= n;
    if (n > 0) last = a + (n - 1) * MINUTE;
  }
  if (minutes === 0) return { minutes: 0, billedMinutes: 0, amount: 0 };
  const block = Math.max(1, rate.blockMinutes);
  const billedMinutes = Math.max(rate.minMinutes, Math.ceil(minutes / block) * block);
  for (let i = 1; i <= billedMinutes - minutes; i++) money += hourlyPriceAt(rate, new Date(last + i * MINUTE)) / 60;
  return { minutes, billedMinutes, amount: Math.round(money / 1000) * 1000 };
}

/** "1 giờ 05", "45 phút". */
export function formatMinutes(m: number): string {
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, '0')}`;
}

/** Kiểm bảng giá trước khi lưu — trả về câu lỗi đầu tiên hoặc null. */
export function timeRateError(r: Pick<TimeRate, 'name' | 'pricePerHour' | 'blockMinutes' | 'minMinutes' | 'windows'>): string | null {
  const money = (v: number) => Number.isInteger(v) && v >= 0 && v <= 100_000_000;
  if (!r.name.trim()) return 'Nhập tên bảng giá';
  if (r.name.trim().length > 60) return 'Tên bảng giá tối đa 60 ký tự';
  if (!money(r.pricePerHour) || r.pricePerHour === 0) return 'Giá mỗi giờ phải lớn hơn 0';
  if (!Number.isInteger(r.blockMinutes) || r.blockMinutes < 1 || r.blockMinutes > 240) return 'Làm tròn từ 1 đến 240 phút';
  if (!Number.isInteger(r.minMinutes) || r.minMinutes < 0 || r.minMinutes > 24 * 60) return 'Tính tối thiểu từ 0 đến 1440 phút';
  if (r.windows.length > 20) return 'Tối đa 20 khung giờ';
  for (const [i, w] of r.windows.entries()) {
    const n = `Khung giờ ${i + 1}`;
    const from = parseHhmm(w.from);
    const to = parseHhmm(w.to);
    if (from === null || from >= 24 * 60) return `${n}: giờ bắt đầu dạng HH:MM`;
    if (to === null) return `${n}: giờ kết thúc dạng HH:MM`;
    if (from === to) return `${n}: giờ bắt đầu và kết thúc phải khác nhau`;
    if (!money(w.pricePerHour) || w.pricePerHour === 0) return `${n}: giá mỗi giờ phải lớn hơn 0`;
    if (!Array.isArray(w.days) || w.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return `${n}: ngày không hợp lệ`;
  }
  return null;
}

export const WEEKDAY_LABEL = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;
