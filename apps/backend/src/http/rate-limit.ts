import type { NextFunction, Request, Response } from 'express';

/**
 * Giới hạn tần suất gọi API của máy POS (/pos, /sync) — chặn máy lỗi vòng lặp / cố tình spam làm nghẽn máy chủ.
 * Thùng token theo từng máy (header x-device-id, không có thì theo IP): đầy `perMinute` lượt, hồi đều mỗi phút.
 * Máy bình thường chỉ gọi vài lượt / phút (đồng bộ 30 giây / lần, mỗi lượt vài request) nên không bao giờ chạm.
 * Bộ nhớ trong — đủ cho 1 máy chủ; vượt → 429 + Retry-After, app tự lùi lại và thử sau.
 */
interface Bucket {
  tokens: number;
  at: number;
}

let perMinute = Number(process.env['POS_RATE_PER_MIN'] ?? 120);
const buckets = new Map<string, Bucket>();

/** Kiểm thử: đổi ngưỡng (và xoá thùng cũ). */
export function setPosRateLimit(n: number): void {
  perMinute = n;
  buckets.clear();
}

function keyOf(req: Request): string {
  const device = req.headers['x-device-id'];
  return typeof device === 'string' && device.length <= 64 ? `d:${device}` : `ip:${req.ip ?? 'unknown'}`;
}

export function posRateLimit(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') return next();
  const now = Date.now();
  const key = keyOf(req);
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    const wait = Math.ceil(((1 - b.tokens) * 60) / perMinute);
    res.setHeader('retry-after', String(Math.max(wait, 1)));
    res.status(429).json({ error: 'Máy gửi quá nhiều yêu cầu — tự thử lại sau ít giây' });
    return;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  next();
}

// Dọn thùng đã đầy lại (máy không gọi nữa) để bộ nhớ không phình
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.at > 5 * 60_000) buckets.delete(k);
}, 5 * 60_000).unref();
