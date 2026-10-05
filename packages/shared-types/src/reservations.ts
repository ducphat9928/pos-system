import type { ID, ISODateString, SyncMeta, VND } from './common.js';

/**
 * Đặt chỗ / lịch hẹn: đặt bàn / phòng (nhà hàng, karaoke) hoặc hẹn làm dịch vụ với nhân viên (nail, spa, tóc).
 * booked = đã đặt · arrived = khách đã tới (mở đơn ở bàn) · cancelled = huỷ · no_show = không tới (giữ cọc).
 */
export type ReservationStatus = 'booked' | 'arrived' | 'cancelled' | 'no_show';

export interface Reservation extends SyncMeta {
  customerId: ID | null;
  customerName: string;
  phone: string | null;
  /** Bàn / phòng / ghế giữ cho khách — null = chưa xếp. */
  tableId: ID | null;
  /** Nhân viên làm (nail, spa…) — ghi tên, không bắt buộc. */
  staffName: string | null;
  /** Dịch vụ / ghi chú ngắn: "Sơn gel + đắp móng", "Phòng VIP sinh nhật". */
  service: string | null;
  startAt: ISODateString;
  durationMinutes: number;
  partySize: number;
  /** Tiền cọc đã thu (ghi một phiếu thu ở sổ thu chi). */
  deposit: VND;
  depositMethod: 'cash' | 'bank' | null;
  /** Đã trừ cọc vào đơn khi thanh toán (hoặc đã hoàn cọc khi huỷ). */
  depositSettled: boolean;
  note: string | null;
  status: ReservationStatus;
  /** Đơn mở ở bàn lúc khách tới. */
  orderId: ID | null;
}

export const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = {
  booked: 'Đã đặt',
  arrived: 'Đã tới',
  cancelled: 'Đã huỷ',
  no_show: 'Không tới',
};

/** Quá giờ hẹn bao nhiêu phút thì coi là trễ (nhắc trên màn hình). */
export const RESERVATION_LATE_MINUTES = 15;

/** Hai khoảng [a, a + da) và [b, b + db) (phút) có chồng nhau không. */
export function overlaps(aStart: string, aMinutes: number, bStart: string, bMinutes: number): boolean {
  const a = Date.parse(aStart);
  const b = Date.parse(bStart);
  return a < b + bMinutes * 60_000 && b < a + aMinutes * 60_000;
}
