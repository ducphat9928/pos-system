/**
 * Ngày lễ Việt Nam tự sinh mỗi năm (gồm lễ âm lịch) → bảng holiday_windows, để mốc ân hạn / khoá tự lùi
 * mà không cần admin nhập tay. Âm lịch tính theo thuật toán của Hồ Ngọc Đức, múi giờ +7.
 */
import type { Db } from '../db/pool.js';

const TZ = 7;
const INT = Math.floor;

function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  return dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
}

function jdToIso(jd: number): string {
  const a = jd + 32044;
  const b = INT((4 * a + 3) / 146097);
  const c = a - INT((b * 146097) / 4);
  const d = INT((4 * c + 3) / 1461);
  const e = c - INT((1461 * d) / 4);
  const m = INT((5 * e + 2) / 153);
  const day = e - INT((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * INT(m / 10);
  const year = b * 100 + d - 4800 + INT(m / 10);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Ngày Julius (theo giờ +7) của sóc thứ k tính từ 1/1/1900. */
function newMoonDay(k: number): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let c1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  c1 = c1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr) - 0.0004 * Math.sin(dr * 3 * Mpr);
  c1 = c1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  c1 = c1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  c1 = c1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  c1 = c1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltaT = T < -11 ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3 : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return INT(jd1 + c1 - deltaT + 0.5 + TZ / 24);
}

/** Cung hoàng đạo (0..11) của mặt trời lúc đầu ngày. */
function sunSector(dayNumber: number): number {
  const T = (dayNumber - 0.5 - TZ / 24 - 2451545.0) / 36525;
  const T2 = T * T;
  const dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  const DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M) + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= Math.PI * 2 * INT(L / (Math.PI * 2));
  return INT((L / Math.PI) * 6);
}

/** Ngày đầu tháng 11 âm của năm dương yy. */
function lunarMonth11(yy: number): number {
  const k = INT((jdFromDate(31, 12, yy) - 2415021) / 29.530588853);
  const nm = newMoonDay(k);
  return sunSector(nm) >= 9 ? newMoonDay(k - 1) : nm;
}

function leapMonthOffset(a11: number): number {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let i = 1;
  let arc = sunSector(newMoonDay(k + i));
  let last: number;
  do {
    last = arc;
    i++;
    arc = sunSector(newMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
}

/** Ngày âm (tháng thường, không nhuận) → YYYY-MM-DD dương lịch. */
export function lunarToSolar(day: number, month: number, lunarYear: number): string {
  const [a11, b11] = month < 11 ? [lunarMonth11(lunarYear - 1), lunarMonth11(lunarYear)] : [lunarMonth11(lunarYear), lunarMonth11(lunarYear + 1)];
  const k = INT(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = month - 11;
  if (off < 0) off += 12;
  if (b11 - a11 > 365 && off >= leapMonthOffset(a11)) off += 1; // năm nhuận: tháng sau tháng nhuận lùi một
  return jdToIso(newMoonDay(k + off) + day - 1);
}

export interface VnHoliday {
  key: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

/**
 * Các kỳ nghỉ lễ của năm dương `year`. Tết Nguyên đán lấy rộng (25 tháng Chạp → mùng 6) vì shop
 * thường nghỉ dài hơn lịch nghỉ chính thức; Quốc khánh lấy 1–3/9 để phủ cả hai cách xếp ngày nghỉ liền kề.
 */
export function vnHolidays(year: number): VnHoliday[] {
  const iso = (m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const gioTo = lunarToSolar(10, 3, year);
  return [
    { key: `vn:${year}:new-year`, name: `Tết Dương lịch ${year}`, startsOn: iso(1, 1), endsOn: iso(1, 1) },
    { key: `vn:${year}:tet`, name: `Tết Nguyên đán ${year}`, startsOn: lunarToSolar(25, 12, year - 1), endsOn: lunarToSolar(6, 1, year) },
    { key: `vn:${year}:hung-kings`, name: `Giỗ Tổ Hùng Vương ${year}`, startsOn: gioTo, endsOn: gioTo },
    { key: `vn:${year}:reunification`, name: `Giải phóng 30/4 & Quốc tế Lao động ${year}`, startsOn: iso(4, 30), endsOn: iso(5, 1) },
    { key: `vn:${year}:national-day`, name: `Quốc khánh ${year}`, startsOn: iso(9, 1), endsOn: iso(9, 3) },
  ];
}

/**
 * Thêm lễ Việt Nam của năm nay và năm sau (năm theo giờ VN) nếu chưa có. Lễ đã có — kể cả admin đã tắt —
 * giữ nguyên. Trả về số kỳ nghỉ vừa thêm.
 */
export async function syncVnHolidays(db: Db, now = Date.now()): Promise<number> {
  const year = Number(new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4));
  let added = 0;
  for (const h of [...vnHolidays(year), ...vnHolidays(year + 1)]) {
    const r = await db.query(
      `INSERT INTO holiday_windows (name, starts_on, ends_on, auto_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (auto_key) DO NOTHING`,
      [h.name, h.startsOn, h.endsOn, h.key],
    );
    added += r.rowCount ?? 0;
  }
  return added;
}
