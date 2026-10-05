import type { ID, ISODateString, SyncMeta, VND } from './common.js';

export type CashEntryType = 'income' | 'expense';

/** Tiền mặt hay qua tài khoản ngân hàng. */
export type CashMethod = 'cash' | 'bank';

/**
 * Phiếu thu / chi nhập tay (tiền điện, lương, thu sửa chữa ngoài…).
 * Tiền bán hàng không ghi ở đây — lấy thẳng từ bảng payments để không nhập trùng.
 */
export interface CashEntry extends SyncMeta {
  type: CashEntryType;
  /** Luôn dương; chiều thu/chi nằm ở `type`. */
  amount: VND;
  category: string;
  method: CashMethod;
  note: string | null;
  /** Thời điểm phát sinh (có thể khác lúc nhập). */
  occurredAt: ISODateString;
  staffId: ID;
  /** Phiếu thu ngân lập phải chờ chủ shop duyệt; chỉ phiếu đã duyệt tính vào sổ. */
  status: CashEntryStatus;
  /** Tên người lập (tài khoản đăng nhập máy); null = máy kích hoạt bằng mã. */
  requestedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: ISODateString | null;
  /** Lý do từ chối / ghi chú khi duyệt. */
  reviewNote: string | null;
}

export type CashEntryStatus = 'approved' | 'pending' | 'rejected';
