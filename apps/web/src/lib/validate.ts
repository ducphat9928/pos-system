/** Kiểm nhanh phía trình duyệt, khớp luật backend (z.email) — trả câu báo lỗi hoặc null. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email: bỏ trống → lỗi khi `required`, sai dạng → "Email không hợp lệ". */
export function emailError(raw: string, required = false): string | null {
  const v = raw.trim();
  if (!v) return required ? 'Nhập email' : null;
  return EMAIL_RE.test(v) ? null : 'Email không hợp lệ';
}
