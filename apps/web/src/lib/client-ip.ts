import 'server-only';
import { headers } from 'next/headers';

/**
 * IP khách → header x-client-ip, để backend giới hạn tần suất theo IP khách chứ không theo IP server web
 * (backend chỉ tin header này từ mạng nội bộ). Caddy ghi X-Forwarded-For = IP thật (sau Cloudflare: CF-Connecting-IP).
 * Chỉ gọi trong request (server action, route handler, trang động).
 */
export async function clientIpHeader(): Promise<Record<string, string>> {
  const h = await headers();
  const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim();
  return ip ? { 'x-client-ip': ip.slice(0, 64) } : {};
}
