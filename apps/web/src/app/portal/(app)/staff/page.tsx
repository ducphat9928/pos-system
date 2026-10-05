import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import type { Employee, PayrollStatus } from '../_payroll/types';
import { PayrollUpsell } from '../_payroll/UpsellCard';
import { EmployeesManager } from './EmployeesManager';
import { StaffManager, type StaffAccount } from './StaffManager';

export const metadata: Metadata = { title: 'Nhân viên' };

export default async function StaffPage() {
  const [staff, status] = await Promise.all([portalBackend<StaffAccount[]>('/portal/staff'), portalBackend<PayrollStatus>('/portal/payroll/status')]);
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
      <StaffManager staff={staff} appUrl={`${webUrl}/app/`} />
    </div>
  );
}
