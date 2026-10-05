import type { Metadata } from 'next';
import { isMonth } from '@pos/shared-types';
import { PageHeader } from '@pos/ui';
import { portalBackend, type OwnerMe } from '@/lib/portal';
import { MonthPicker } from '../_payroll/MonthPicker';
import { currentMonth, monthLabel, type PayrollRow, type PayrollStatus } from '../_payroll/types';
import { PayrollUpsell } from '../_payroll/UpsellCard';
import { PayrollView } from './PayrollView';

export const metadata: Metadata = { title: 'Lương' };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const q = (await searchParams).month ?? '';
  const month = isMonth(q) ? q : currentMonth();
  const status = await portalBackend<PayrollStatus>('/portal/payroll/status');
  if (!status.enabled) {
    return (
      <div className="stack" style={{ gap: 20 }}>
        <PageHeader title="Lương" />
        <PayrollUpsell />
      </div>
    );
  }
  const [payroll, me] = await Promise.all([portalBackend<{ rows: PayrollRow[] }>(`/portal/payroll?month=${month}`), portalBackend<OwnerMe>('/portal/me')]);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title={`Lương · ${monthLabel(month)}`}
        subtitle="Tính từ chấm công + mức lương; cộng phụ cấp, thưởng; trừ phạt, tiền đã ứng"
        actions={<MonthPicker month={month} path="/portal/payroll" />}
      />
      <PayrollView month={month} rows={payroll.rows} shopName={me.tenantName} />
    </div>
  );
}
