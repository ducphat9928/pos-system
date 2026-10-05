import { isIP } from 'node:net';
import type { Db } from '../db/pool.js';
import { HttpError } from '../http/errors.js';

/**
 * Mạng của cửa hàng (migration 030): thu ngân chỉ đăng nhập app bán hàng khi IP công cộng của máy
 * nằm trong danh sách. IPv4 so khớp đúng địa chỉ; IPv6 so theo dải /64 (nhà mạng cấp cả dải cho một modem,
 * địa chỉ từng máy trong dải đổi liên tục).
 */

/** Khoá so khớp của một IP; null khi không phải IP hợp lệ. */
export function networkKey(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let ip = raw.trim();
  if (ip.toLowerCase().startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  const v = isIP(ip);
  if (v === 4) return ip;
  if (v !== 6) return null;
  return `${expandV6(ip).slice(0, 4).join(':')}::/64`;
}

function expandV6(ip: string): string[] {
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...h, ...Array<string>(8 - h.length - t.length).fill('0'), ...t] : h;
  return groups.map((g) => g.replace(/^0+(?=.)/, ''));
}

/** Lần kích hoạt đầu (chưa có mạng nào): lưu mạng đang dùng làm mạng của cửa hàng. */
export async function rememberFirstNetwork(db: Db, tenantId: string, ip: string | undefined): Promise<void> {
  const key = networkKey(ip);
  if (!key) return;
  await db.query(
    `INSERT INTO tenant_networks (tenant_id, ip, label, source)
     SELECT $1, $2, 'Mạng lúc cài đặt', 'setup' WHERE NOT EXISTS (SELECT 1 FROM tenant_networks WHERE tenant_id = $1)
     ON CONFLICT (tenant_id, ip) DO NOTHING`,
    [tenantId, key],
  );
}

/** Thu ngân đăng nhập ngoài mạng của cửa hàng → chặn. Shop chưa có mạng nào thì không giới hạn. */
export async function assertCashierNetwork(db: Db, tenantId: string, ip: string | undefined): Promise<void> {
  const r = await db.query<{ ip: string }>('SELECT ip FROM tenant_networks WHERE tenant_id = $1', [tenantId]);
  if (!r.rowCount) return;
  const key = networkKey(ip);
  if (key && r.rows.some((n) => n.ip === key)) return;
  throw new HttpError(
    403,
    `Tài khoản thu ngân chỉ đăng nhập được khi dùng mạng của cửa hàng. Nhờ chủ shop vào Cổng chủ cửa hàng → Nhân viên → Mạng cửa hàng để thêm mạng này (IP ${key ?? 'không rõ'}).`,
  );
}
