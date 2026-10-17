import type { Metadata } from 'next';
import { isMonth } from '@pos/shared-types';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import { MonthPicker } from '../_payroll/MonthPicker';
import { currentMonth, monthLabel, type Employee, type PayrollRow, type PayrollSettings, type PayrollStatus, type Shift } from '../_payroll/types';
import { PayrollUpsell } from '../_payroll/UpsellCard';
import { AttendanceView } from './AttendanceView';

export const metadata: Metadata = { title: 'Chấm công' };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const q = (await searchParams).month ?? '';
  const month = isMonth(q) ? q : currentMonth();
  const status = await portalBackend<PayrollStatus>('/portal/payroll/status');
  if (!status.enabled) {
    return (
      <div className="stack" style={{ gap: 20 }}>
        <PageHeader title="Chấm công" />
        <PayrollUpsell />
      </div>
    );
  }
  const [settings, employees, shifts, payroll] = await Promise.all([
    portalBackend<PayrollSettings>('/portal/payroll/settings'),
    portalBackend<Employee[]>('/portal/employees'),
    portalBackend<Shift[]>(`/portal/attendance?month=${month}`),
    portalBackend<{ rows: PayrollRow[] }>(`/portal/payroll?month=${month}`),
  ]);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title={`Chấm công · ${monthLabel(month)}`}
        subtitle="Nhân viên vào ca / ra ca bằng PIN trên máy bán hàng — công tính trong giờ làm của shop; chủ shop thêm tăng ca, bù công quên chấm ở đây"
        actions={<MonthPicker month={month} path="/portal/attendance" />}
      />
      <AttendanceView month={month} settings={settings} employees={employees} shifts={shifts} closedIds={payroll.rows.filter((r) => r.payslip).map((r) => r.employeeId)} />
    </div>
  );
}
