import type { Metadata } from 'next';
import { PageHeader } from '@pos/ui';
import { portalBackend } from '@/lib/portal';
import { CashReview, type CashRequest } from './CashReview';

export const metadata: Metadata = { title: 'Thu chi' };

export default async function CashbookPage() {
  const { pending, reviewed } = await portalBackend<{ pending: CashRequest[]; reviewed: CashRequest[] }>('/portal/cash-entries');
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Duyệt thu chi" subtitle="Phiếu thu / chi thu ngân lập trên máy bán hàng — duyệt mới tính vào sổ thu chi của cửa hàng" />
      <CashReview pending={pending} reviewed={reviewed} />
    </div>
  );
}
