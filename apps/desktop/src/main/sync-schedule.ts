/**
 * Nhịp đồng bộ — tránh hàng trăm máy dồn vào máy chủ cùng một lúc (vd cả khu mất mạng rồi có lại):
 * - bình thường 30 giây / lượt, lệch ngẫu nhiên ±20% để các máy không gọi trùng nhịp;
 * - lỗi (mất mạng, máy chủ quá tải 429 / 5xx) → lùi dần 1 → 2 → 4 … phút, tối đa 10 phút; thành công là về nhịp thường.
 */
export const SYNC_INTERVAL_MS = 30_000;
export const SYNC_MAX_BACKOFF_MS = 10 * 60_000;

export function nextSyncDelay(failures: number, random = Math.random()): number {
  const base = failures <= 0 ? SYNC_INTERVAL_MS : Math.min(SYNC_INTERVAL_MS * 2 ** failures, SYNC_MAX_BACKOFF_MS);
  return Math.round(base * (0.8 + 0.4 * random));
}

/** Nén body lớn trước khi gửi (gzip — máy chủ tự giải nén): dữ liệu đồng bộ JSON giảm ~70–80%. */
export const GZIP_MIN_BYTES = 8 * 1024;

export async function gzipText(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
