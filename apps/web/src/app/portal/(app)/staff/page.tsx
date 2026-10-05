import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import type { Employee, PayrollStatus } from '../_payroll/types';
import { PayrollUpsell } from '../_payroll/UpsellCard';
import { EmployeesManager } from './EmployeesManager';
import { NetworksCard, type ShopNetwork } from './NetworksCard';
import { StaffManager, type StaffAccount } from './StaffManager';

export const metadata: Metadata = { title: 'Nhân viên' };

export default async function StaffPage() {
  const [staff, status, networks] = await Promise.all([
    portalBackend<StaffAccount[]>('/portal/staff'),
    portalBackend<PayrollStatus>('/portal/payroll/status'),
    portalBackend<ShopNetwork[]>('/portal/networks'),
  ]);
  const employees = status.enabled ? await portalBackend<Employee[]>('/portal/employees') : [];
  const webUrl = (process.env['PUBLIC_WEB_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Nhân viên" subtitle="Hồ sơ, cách tính lương, PIN chấm công và tài khoản đăng nhập app bán hàng" />
      {status.enabled ? (
        <EmployeesManager employees={employees} accounts={staff.filter((s) => s.role === 'cashier')} maxStaff={status.maxStaff} />
      ) : (
        <PayrollUpsell />
      )}
      <StaffManager staff={staff} maxStaff={status.maxStaff} appUrl={`${webUrl}/app/`} />
      {/* Mạng cửa hàng chỉ để giới hạn thu ngân — gói 1 tài khoản (chưa có thu ngân) thì ẩn */}
      {(status.maxStaff > 0 || staff.some((s) => s.role === 'cashier')) && <NetworksCard networks={networks} currentIp={await clientNetwork()} />}
    </div>
  );
}

/**
 * Mạng trình duyệt chủ shop đang dùng (Caddy / Next ghi x-forwarded-for) — điền sẵn khi "Thêm mạng".
 * Cùng quy tắc với backend license/network.ts: IPv4 nguyên địa chỉ, IPv6 theo dải /64.
 */
async function clientNetwork(): Promise<string | null> {
  const h = await headers();
  const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim().replace(/^::ffff:(?=\d+\.)/i, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
  if (!ip.includes(':')) return null;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const hs = head ? head.split(':') : [];
  const ts = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...hs, ...Array<string>(Math.max(0, 8 - hs.length - ts.length)).fill('0'), ...ts] : hs;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
