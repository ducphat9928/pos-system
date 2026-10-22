import type { NextFunction, Request, Response } from 'express';
import { clientIp, forwardedClientIp, isInternal } from './client-ip.js';

/**
 * Giới hạn tần suất bằng thùng token trong bộ nhớ (đủ cho 1 máy chủ): đầy `perMinute` lượt, hồi đều mỗi phút.
 * Vượt → 429 + Retry-After. Xem docs/ANTI_ABUSE_PLAN.md.
 */
interface Bucket {
  tokens: number;
  at: number;
}

interface Limiter {
  perMinute: number;
  buckets: Map<string, Bucket>;
}

const limiters: Limiter[] = [];

function newLimiter(perMinute: number): Limiter {
  const l = { perMinute, buckets: new Map<string, Bucket>() };
  limiters.push(l);
  return l;
}

/** Lấy 1 lượt của `key`; hết lượt → số giây phải chờ, còn → null. */
function take(l: Limiter, key: string): number | null {
  const now = Date.now();
  const b = l.buckets.get(key) ?? { tokens: l.perMinute, at: now };
  b.tokens = Math.min(l.perMinute, b.tokens + ((now - b.at) / 60_000) * l.perMinute);
  b.at = now;
  l.buckets.set(key, b);
  if (b.tokens < 1) return Math.max(Math.ceil(((1 - b.tokens) * 60) / l.perMinute), 1);
  b.tokens -= 1;
  return null;
}

function tooMany(res: Response, wait: number, error: string): void {
  res.setHeader('retry-after', String(wait));
  res.status(429).json({ error });
}

/**
 * Máy POS (/pos, /sync) — chặn máy lỗi vòng lặp / cố tình spam làm nghẽn máy chủ.
 * Thùng theo từng máy (header x-device-id, không có thì theo IP). Máy bình thường chỉ gọi vài lượt / phút
 * (đồng bộ 30 giây / lần, mỗi lượt vài request) nên không bao giờ chạm; app tự lùi lại khi nhận 429.
 */
const pos = newLimiter(Number(process.env['POS_RATE_PER_MIN'] ?? 120));

/** Kiểm thử: đổi ngưỡng (và xoá thùng cũ). */
export function setPosRateLimit(n: number): void {
  pos.perMinute = n;
  pos.buckets.clear();
}

function deviceKey(req: Request): string {
  const device = req.headers['x-device-id'];
  return typeof device === 'string' && device.length <= 64 ? `d:${device}` : `ip:${req.ip ?? 'unknown'}`;
}

export function posRateLimit(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') return next();
  const wait = take(pos, deviceKey(req));
  if (wait !== null) return tooMany(res, wait, 'Máy gửi quá nhiều yêu cầu — tự thử lại sau ít giây');
  next();
}

/**
 * Giới hạn theo IP thật của khách cho route công khai / chưa đăng nhập.
 * Request server web gọi hộ mà không kèm x-client-ip (trang render ở server, vd bảng giá) không tính —
 * nếu không, mọi khách dùng chung IP của server web. Ở các chỗ khách tự bấm, server web gửi kèm IP khách.
 */
export function ipRateLimit(perMinute: number, error: string) {
  const l = newLimiter(perMinute);
  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'OPTIONS') return next();
    if (isInternal(req.ip ?? '') && !forwardedClientIp(req)) return next();
    const wait = take(l, clientIp(req));
    if (wait !== null) return tooMany(res, wait, error);
    next();
  };
  /** Kiểm thử: đổi ngưỡng (và xoá thùng cũ). */
  middleware.setLimit = (n: number) => {
    l.perMinute = n;
    l.buckets.clear();
  };
  return middleware;
}

/** Đăng nhập, kích hoạt máy, Zalo: mỗi lượt băm mật khẩu tốn CPU — chặn dò mật khẩu nhiều email / làm nghẽn máy chủ. */
export const authRateLimit = ipRateLimit(Number(process.env['AUTH_RATE_PER_MIN'] ?? 20), 'Thử quá nhiều lần — đợi 1 phút rồi thử lại');

/**
 * Mọi /public/*: rộng tay vì cả quán dùng chung một IP wifi (khách gọi món QR hỏi trạng thái 4 giây / lần ≈ 15 lượt / phút / người).
 * Chặn một máy spam liên tục; đánh hàng loạt từ nhiều IP do Cloudflare lo.
 */
export const publicRateLimit = ipRateLimit(Number(process.env['PUBLIC_RATE_PER_MIN'] ?? 600), 'Quá nhiều yêu cầu — thử lại sau ít giây');

// Dọn thùng đã đầy lại (không gọi nữa) để bộ nhớ không phình
setInterval(() => {
  const now = Date.now();
  for (const l of limiters) for (const [k, b] of l.buckets) if (now - b.at > 5 * 60_000) l.buckets.delete(k);
}, 5 * 60_000).unref();
