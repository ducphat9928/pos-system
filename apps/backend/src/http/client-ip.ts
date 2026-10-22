import type { Request } from 'express';

/** IP mạng nội bộ / cùng máy (server web gọi sang). */
export const isInternal = (ip: string) => /^(::1|127\.|::ffff:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:(10|192\.168)\.)/.test(ip);

/** IP khách do server web (Next) chuyển tiếp qua x-client-ip — chỉ tin khi request đến từ mạng nội bộ; không có → null. */
export function forwardedClientIp(req: Request): string | null {
  const fwd = req.headers['x-client-ip'];
  return isInternal(req.ip ?? '') && typeof fwd === 'string' && fwd.trim() ? fwd.trim().slice(0, 64) : null;
}

/**
 * IP thật của khách. Sau Caddy (TRUST_PROXY) req.ip đã là IP khách; request do server web gọi hộ thì lấy x-client-ip.
 * Gọi thẳng từ ngoài thì x-client-ip bị bỏ qua (không giả IP để né giới hạn được).
 */
export function clientIp(req: Request): string {
  return forwardedClientIp(req) ?? (req.ip ?? '').slice(0, 64);
}
