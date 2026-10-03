/**
 * Tạo chuỗi VietQR (chuẩn EMVCo Merchant-Presented QR của NAPAS) để mọi app ngân hàng quét được.
 * Hàm thuần, không phụ thuộc mạng — sinh QR hoàn toàn offline.
 *
 * Cấu trúc (mỗi trường = ID 2 số + độ dài 2 số + giá trị):
 *   00 Payload format "01"
 *   01 Point of initiation: "12" = QR động (có số tiền), "11" = QR tĩnh
 *   38 Merchant account: 00 GUID "A000000727" | 01 (00 BIN, 01 số TK) | 02 "QRIBFTTA" (chuyển đến tài khoản)
 *   53 Tiền tệ "704" (VND) · 54 Số tiền · 58 Quốc gia "VN"
 *   62 Dữ liệu thêm: 08 Nội dung chuyển khoản
 *   63 CRC16-CCITT (tính trên toàn chuỗi kể cả "6304")
 */

export interface VietQrInput {
  bankBin: string;
  accountNo: string;
  /** VND, số nguyên. Bỏ trống/0 = QR tĩnh (khách tự nhập số tiền). */
  amount?: number;
  /** Nội dung chuyển khoản, sẽ được bỏ dấu và giới hạn 25 ký tự. */
  description?: string;
}

const GUID = 'A000000727';
const SERVICE_TO_ACCOUNT = 'QRIBFTTA';
const MAX_DESCRIPTION = 25;

function tlv(id: string, value: string): string {
  if (value.length > 99) throw new Error(`Trường ${id} quá dài`);
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/** CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Bỏ dấu tiếng Việt, chỉ giữ chữ/số/khoảng trắng — nhiều ngân hàng từ chối ký tự khác trong nội dung. */
export function sanitizeDescription(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DESCRIPTION);
}

export function validateVietQr(input: Pick<VietQrInput, 'bankBin' | 'accountNo'>): string | null {
  if (!/^\d{6}$/.test(input.bankBin)) return 'Chưa chọn ngân hàng';
  if (!/^[0-9A-Za-z]{4,19}$/.test(input.accountNo)) return 'Số tài khoản phải gồm 4–19 chữ số/chữ cái, không dấu cách';
  return null;
}

export function buildVietQr({ bankBin, accountNo, amount, description }: VietQrInput): string {
  const err = validateVietQr({ bankBin, accountNo });
  if (err) throw new Error(err);
  if (amount !== undefined && (!Number.isInteger(amount) || amount < 0)) throw new Error('Số tiền không hợp lệ');

  const dynamic = !!amount;
  const merchant = tlv('00', GUID) + tlv('01', tlv('00', bankBin) + tlv('01', accountNo)) + tlv('02', SERVICE_TO_ACCOUNT);
  const desc = description ? sanitizeDescription(description) : '';

  const payload =
    tlv('00', '01') +
    tlv('01', dynamic ? '12' : '11') +
    tlv('38', merchant) +
    tlv('53', '704') +
    (dynamic ? tlv('54', String(amount)) : '') +
    tlv('58', 'VN') +
    (desc ? tlv('62', tlv('08', desc)) : '') +
    '6304';
  return payload + crc16(payload);
}
