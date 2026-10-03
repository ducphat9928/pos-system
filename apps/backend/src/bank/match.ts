/**
 * Nhận diện nội dung chuyển khoản. Ngân hàng hay đổi nội dung: viết hoa/thường lẫn lộn,
 * chèn mã giao dịch, xoá dấu cách hoặc ký tự đặc biệt — nên chuẩn hoá trước khi tìm mã.
 */
export type Match = { type: 'invoice'; code: string } | { type: 'pos_order'; code: string } | { type: 'none' };

export function classifyDescription(description: string): Match {
  const s = description.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const inv = /INV\d{9}/.exec(s);
  if (inv) return { type: 'invoice', code: inv[0] };
  // Mã đơn POS (desktop src/main/repos/orders.ts): HD + yyMMdd + số máy 2 số + STT 4 số (12 số);
  // bản cũ chưa có số máy: HD + yyMMdd + STT (10 số).
  // Ưu tiên tìm nguyên "từ" trong nội dung gốc — sau khi bỏ dấu cách, số phía sau dính vào mã gây đọc nhầm.
  const words = description.toUpperCase().split(/[^A-Z0-9]+/);
  const whole = words.find((w) => /^HD(\d{12}|\d{10})$/.test(w));
  if (whole) return { type: 'pos_order', code: whole };
  const hd = /HD\d{12}/.exec(s) ?? /HD\d{10}/.exec(s);
  if (hd) return { type: 'pos_order', code: hd[0] };
  return { type: 'none' };
}
