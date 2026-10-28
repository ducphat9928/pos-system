/**
 * Tách giao dịch tiền vào từ thông báo app ngân hàng trên máy Android của shop (nguồn 'android_notify').
 * Máy chỉ chuyển nguyên văn tiêu đề + nội dung thông báo — mẫu đổi thì sửa ở đây, không phải phát hành lại APK.
 *
 * MB Bank (com.mbmobile), vd:
 *   "TK 03xxx789|GD: +150,000VND 28/10/26 10:15 |SD: 1,234,567VND|ND: NGUYEN VAN A chuyen tien HD2610280001"
 * Dự phòng cho mẫu khác: "+150.000 VND" / "+150,000đ" và "ND:" / "Nội dung:".
 */
import { createHash } from 'node:crypto';

/** App ngân hàng máy Android được phép chuyển thông báo (APK lọc theo danh sách này). */
export const NOTIFY_PACKAGES = ['com.mbmobile'] as const;

export interface ParsedNotify {
  amount: number;
  description: string;
  accountNumber: string | null;
  /** Mã chống trùng: hai máy Android cùng nhận một thông báo → cùng mã (dòng số dư khác nhau ở mỗi giao dịch). */
  txnId: string;
}

const digits = (s: string) => Number(s.replace(/[^\d]/g, ''));

/** null = không phải tiền vào (tiền ra, quảng cáo, OTP…). */
export function parseBankNotification(title: string, text: string): ParsedNotify | null {
  const body = text.replace(/\s+/g, ' ').trim();
  const m = /GD:\s*([+-])\s*([\d.,]+)\s*(?:VND|đ)/i.exec(body) ?? /(?:^|[\s|:])([+-])\s?([\d][\d.,]*)\s*(?:VND|đ)\b/i.exec(body);
  if (!m || m[1] !== '+') return null;
  const amount = digits(m[2]!);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const nd = /(?:\bND|Nội dung|Noi dung)\s*:\s*(.*)$/i.exec(body);
  const acc = /\bTK\s*:?\s*([0-9xX*]{4,})/.exec(body);
  return {
    amount,
    description: (nd?.[1] ?? body).trim().slice(0, 500),
    accountNumber: acc?.[1] ?? null,
    txnId: createHash('sha256').update(`${title.trim()}\n${body}`).digest('hex').slice(0, 40),
  };
}
