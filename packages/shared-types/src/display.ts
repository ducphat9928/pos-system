/**
 * Màn hình khách / hộp QR (thiết bị quầy): máy POS đẩy trạng thái, màn hình phía khách hiển thị.
 * Dùng cho màn hình thứ 2 của máy POS và cho máy tính bảng / điện thoại cũ làm "hộp QR + loa" (trang /man-hinh-khach).
 */
export interface DisplayLine {
  name: string;
  qty: number;
  total: number;
}

export type DisplayState =
  /** Chờ khách: tên shop, lời chào. */
  | { kind: 'idle'; shopName: string }
  /** Đang bán: các món trong giỏ + tổng tiền. */
  | { kind: 'cart'; shopName: string; lines: DisplayLine[]; itemCount: number; discount: number; total: number }
  /** Khách chuyển khoản: mã VietQR đúng số tiền, nội dung = mã đơn. */
  | {
      kind: 'qr';
      shopName: string;
      amount: number;
      orderCode: string;
      bankBin: string;
      bankName: string;
      accountNo: string;
      accountName: string;
    }
  /** Đã thanh toán: cảm ơn; chuyển khoản thì loa đọc "Đã nhận … đồng". */
  | { kind: 'paid'; shopName: string; amount: number; method: 'cash' | 'vietqr' | 'card'; change: number };

/** Giỏ dài chỉ gửi N món cuối (màn hình khách chỉ hiện được vậy; giữ gói tin nhỏ). */
export const DISPLAY_MAX_LINES = 12;
