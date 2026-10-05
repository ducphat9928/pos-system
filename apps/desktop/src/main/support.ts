/**
 * Hỗ trợ: hồ sơ nhà cung cấp (hotline / Zalo / email — Admin sửa ở "Hồ sơ nhà cung cấp") + báo cáo sự cố.
 * Hồ sơ đọc từ máy chủ (GET /public/support, không cần kích hoạt) và lưu lại trên máy để mất mạng vẫn hiện được.
 * Báo sự cố gửi kèm thông tin kỹ thuật: phiên bản, hệ điều hành, tên máy, trạng thái gói, vài chục dòng log cuối.
 */
import { app } from 'electron';
import { hostname, release } from 'node:os';
import type { IncidentReportInput, SupportInfo } from '@shared/ipc';
import { getDb } from './db/database';
import { getLicenseState, posRequest, serverBaseUrl } from './license';
import { readLogs } from './logging';
import { getSettings } from './repos/settings';

const KEY = 'support_info';
const EMPTY: SupportInfo = { name: null, phone: null, zalo: null, email: null, address: null, website: null, facebook: null, hours: null };

function cached(): SupportInfo {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return row ? { ...EMPTY, ...(JSON.parse(row.value) as Partial<SupportInfo>) } : EMPTY;
}

/** Hồ sơ hỗ trợ: lấy mới từ máy chủ (tối đa 5 giây), lỗi mạng thì dùng bản đã lưu. */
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

/** Gửi báo cáo sự cố về Admin (cần mạng + máy đã kích hoạt). */
export async function reportIncident(input: IncidentReportInput): Promise<{ code: string }> {
  const lic = getLicenseState();
  // 60 dòng log cuối, tối đa 8 KB — đủ để kỹ thuật xem lỗi vừa gặp
  const logs = readLogs().split(/\r?\n/).filter(Boolean).slice(-60).join('\n').slice(-8000);
  const context = {
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    os: `${process.platform} ${release()}`,
    machine: hostname(),
    shopName: getSettings().shopName || null,
    license: lic.status === 'active' ? `${lic.claims.plan?.code ?? 'chưa có gói'} · ${lic.phase}` : lic.status,
    ...(input.errorText ? { lastError: input.errorText.slice(0, 1000) } : {}),
    logs,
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
      source: 'desktop',
      context,
    },
    'Không kết nối được máy chủ — gọi hotline hỗ trợ',
  );
}
