/**
 * Nhận diện nội dung chuyển khoản. Ngân hàng hay đổi nội dung: viết hoa/thường lẫn lộn,
 * chèn mã giao dịch, xoá dấu cách hoặc ký tự đặc biệt — nên chuẩn hoá trước khi tìm mã.
 */
export type Match = { type: 'invoice'; code: string } | { type: 'pos_order'; code: string } | { type: 'none' };

export function classifyDescription(description: string): Match {
  const s = description.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const inv = /INV\d{9}/.exec(s);
  if (inv) return { type: 'invoice', code: inv[0] };
  // Mã đơn POS: HD + yyMMdd + STT 4 số (desktop src/main/repos/orders.ts) — xử lý ở bước F.
  const hd = /HD\d{10}/.exec(s);
  if (hd) return { type: 'pos_order', code: hd[0] };
  return { type: 'none' };
}
