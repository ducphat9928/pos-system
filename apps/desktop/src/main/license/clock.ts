/**
 * Giờ dùng để tính hạn license — chống chỉnh lùi giờ máy để kéo dài hạn khi offline.
 * Không bao giờ lùi về trước:
 *  - mốc lớn nhất app từng thấy (`maxSeen`, lưu trên máy);
 *  - thời điểm MÁY CHỦ ký license (`serverFloor` = iat, nằm trong token có chữ ký — sửa là sai chữ ký).
 *    Mỗi lần có mạng làm mới license, mốc này tiến theo giờ máy chủ, nên lùi giờ trước khi app kịp "thấy"
 *    giờ thật, hay xoá mốc maxSeen trong DB, đều không kéo hạn về trước lần làm mới gần nhất.
 * Lệch đồng hồ bình thường (vài phút) nằm trong `tolerance` nên không bị báo chỉnh giờ.
 */
export const ROLLBACK_TOLERANCE_MS = 60 * 60_000;

export function effectiveTime(real: number, maxSeen: number, serverFloor = 0, tolerance = ROLLBACK_TOLERANCE_MS): { now: number; rollback: boolean; nextMaxSeen: number } {
  const floor = Math.max(maxSeen, serverFloor);
  return {
    now: Math.max(real, floor),
    rollback: real < floor - tolerance,
    nextMaxSeen: Math.max(real, maxSeen),
  };
}

const DAY = 86_400_000;

export interface OfflineStatus {
  /** Số ngày tối đa được dùng không kết nối (theo chế độ mạng của shop). */
  maxDays: number;
  /** Còn bao nhiêu ngày phải lên mạng xác thực (âm = đã quá). */
  daysLeft: number;
  /** Đã quá hạn chưa lên mạng → khoá bán hàng đến khi làm mới license thành công. */
  exceeded: boolean;
}

/**
 * Máy phải lên mạng làm mới license ít nhất mỗi `maxDays` ngày, tính từ lúc máy chủ ký license (`iatMs`).
 * `now` là giờ đã chống lùi (effectiveTime) nên chỉnh đồng hồ máy không kéo dài được.
 */
export function offlineStatus(iatMs: number, maxDays: number | undefined, now: number): OfflineStatus | null {
  if (!maxDays) return null; // license cũ chưa có giới hạn
  const deadline = iatMs + maxDays * DAY;
  return { maxDays, daysLeft: Math.ceil((deadline - now) / DAY), exceeded: now >= deadline };
}
