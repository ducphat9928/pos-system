/** Mốc 0h ngày 1 tháng này theo giờ Việt Nam (UTC+7, không đổi giờ) — khớp cách Tổng quan tính “tháng này”. */
export function vnMonthStart(now = new Date()): number {
  const vn = new Date(now.getTime() + 7 * 3600_000);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1) - 7 * 3600_000;
}

/** "2026-10" → [0h ngày 1 tháng đó, 0h ngày 1 tháng sau) theo giờ Việt Nam; sai định dạng → null. */
export function vnMonthRange(ym: string): { from: Date; to: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return { from: new Date(Date.UTC(y, mo, 1) - 7 * 3600_000), to: new Date(Date.UTC(y, mo + 1, 1) - 7 * 3600_000) };
}

/** "2026-10" → "Tháng 10/2026". */
export const monthTitle = (ym: string) => `Tháng ${Number(ym.slice(5))}/${ym.slice(0, 4)}`;

/** ?plan= hợp lệ để gửi backend: id gói (uuid) hoặc none — giá trị lạ bỏ qua thay vì làm lỗi trang. */
export const isPlanFilter = (v: string) => v === 'none' || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
