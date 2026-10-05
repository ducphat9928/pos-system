import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import type { SupportInfo } from '@/lib/support';
import { SupportCenter, type OwnerIncident } from './SupportCenter';

export const metadata: Metadata = { title: 'Hỗ trợ' };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { rows, support } = await portalBackend<{ rows: OwnerIncident[]; support: SupportInfo }>('/portal/incidents');
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Hỗ trợ" subtitle="Gặp sự cố máy in, thanh toán, đồng bộ…? Gửi báo cáo — kỹ thuật xử lý và trả lời ngay tại đây" />
      <SupportCenter incidents={rows} support={support} errorRef={error ?? null} />
    </div>
  );
}
