/**
 * Hỗ trợ trên app điện thoại (giống desktop src/main/support.ts, bỏ phần đọc file log của Electron):
 * thông tin hotline lấy từ máy chủ (lưu lại dùng khi mất mạng) + gửi báo cáo sự cố về Admin.
 */
import type { IncidentReportInput, SupportInfo } from '@shared/ipc';
import { getDb } from '../../../desktop/src/main/db/database';
import { getLicenseState, posRequest, serverBaseUrl } from '../../../desktop/src/main/license';
import { getSettings } from '../../../desktop/src/main/repos/settings';
import { hostname, platform } from './shims/os';

const KEY = 'support_info';
const EMPTY: SupportInfo = { name: null, phone: null, zalo: null, email: null, address: null, website: null, facebook: null, hours: null };

function cached(): SupportInfo {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return row ? { ...EMPTY, ...(JSON.parse(row.value) as Partial<SupportInfo>) } : EMPTY;
}

export async function supportInfo(): Promise<SupportInfo> {
  try {
    const res = await fetch(`${serverBaseUrl()}/public/support`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return cached();
    const data = { ...EMPTY, ...((await res.json()) as Partial<SupportInfo>) };
    getDb()
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(KEY, JSON.stringify(data));
    return data;
  } catch {
    return cached();
  }
}

export function reportIncident(input: IncidentReportInput): Promise<{ code: string }> {
  const lic = getLicenseState();
  const context = {
    appVersion: __APP_VERSION__,
    os: platform(),
    machine: hostname(),
    shopName: getSettings().shopName || null,
    license: lic.status === 'active' ? `${lic.claims.plan?.code ?? 'chưa có gói'} · ${lic.phase}` : lic.status,
    ...(input.errorText ? { lastError: input.errorText.slice(0, 1000) } : {}),
  };
  return posRequest<{ code: string }>(
    'POST',
    '/pos/incidents',
    {
      category: input.category,
      severity: input.severity,
      description: input.description,
      contactName: input.contactName || null,
      contactPhone: input.contactPhone || null,
      source: 'mobile',
      context,
    },
    'Không kết nối được máy chủ — gọi hotline hỗ trợ',
  );
}
