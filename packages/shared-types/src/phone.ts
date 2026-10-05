/**
 * Số điện thoại — chuẩn hoá dùng chung backend / app: bỏ dấu cách . - ( ), +84 → 0, chỉ còn chữ số (giữ + đầu với số nước ngoài).
 * Hợp lệ: 8–15 chữ số (di động VN 10 số, bàn 10–11 số, nước ngoài tới 15).
 */

/** Ký tự được phép khi nhập số điện thoại (trước khi chuẩn hoá) — có chữ cái là sai. */
export const PHONE_INPUT_RE = /^[\d\s.()+-]*$/;
export const PHONE_RE = /^\+?\d{8,15}$/;

export function normalizePhone(raw: string): string {
  const t = raw.trim();
  const plus = t.startsWith('+');
  const digits = t.replace(/\D/g, '');
  if (plus && digits.startsWith('84')) return `0${digits.slice(2)}`;
  return plus ? `+${digits}` : digits;
}

/** null = hợp lệ (hoặc bỏ trống); chuỗi = lý do sai. */
export function phoneError(raw: string): string | null {
  if (!raw.trim()) return null;
  if (!PHONE_INPUT_RE.test(raw)) return 'Số điện thoại chỉ gồm chữ số';
  return PHONE_RE.test(normalizePhone(raw)) ? null : 'Số điện thoại phải có 8–15 chữ số';
}
