/** Mốc 0h ngày 1 tháng này theo giờ Việt Nam (UTC+7, không đổi giờ) — khớp cách Tổng quan tính “tháng này”. */
export function vnMonthStart(now = new Date()): number {
  const vn = new Date(now.getTime() + 7 * 3600_000);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1) - 7 * 3600_000;
}
