'use client';

import { useEffect, useState, useTransition } from 'react';
import { BarChart3 } from 'lucide-react';
import { Alert, Card, Segmented, Select } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { USAGE_GROUPS, usageRange, type UsageBill, type UsageGroup, type UsagePoint } from '@/lib/bank-usage';
import type { ShopBankBilling } from '@/lib/types';
import { UsageTable } from '../../bank-usage/UsageTable';
import { getTenantBankUsage } from '../../../actions';

type Point = UsagePoint & { bill: UsageBill | null };

/** Khoảng xem hợp với từng kiểu gộp. */
const RANGES: Record<UsageGroup, { id: '7d' | '30d' | '90d' | 'year'; label: string }[]> = {
  day: [
    { id: '7d', label: '7 ngày qua' },
    { id: '30d', label: '30 ngày qua' },
    { id: '90d', label: '90 ngày qua' },
  ],
  week: [
    { id: '90d', label: '90 ngày qua' },
    { id: 'year', label: 'Năm nay' },
  ],
  month: [{ id: 'year', label: 'Năm nay' }],
};

/** Lượt tiền vào của shop theo ngày / tuần / tháng; tháng đã chốt hiện hoá đơn, kỳ khác ước tính theo đơn giá hiện tại. */
export function BankUsageCard({ tenantId, billing }: { tenantId: string; billing: ShopBankBilling }) {
  const [group, setGroup] = useState<UsageGroup>('day');
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'year'>('30d');
  const [points, setPoints] = useState<Point[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const { from, to } = usageRange(range);
    start(async () => {
      const r = await getTenantBankUsage(tenantId, group, from, to);
      if (r.ok) {
        setPoints(r.points as Point[]);
        setError(null);
      } else setError(r.error);
    });
  }, [tenantId, group, range]);

  const pickGroup = (g: UsageGroup) => {
    setGroup(g);
    if (!RANGES[g].some((r) => r.id === range)) setRange(RANGES[g][0]!.id);
  };

  const fee = (p: Point) => {
    if (p.bill) return p.bill.invoiceCode ? `${formatVnd(p.bill.total ?? 0)}đ · ${p.bill.invoiceCode}` : <span className="muted">0đ (đã chốt)</span>;
    if (billing.mode === 'per_use') return <span className="muted">~{formatVnd(p.uses * billing.perUseFee)}đ</span>;
    return <span className="muted">—</span>;
  };
  const total = points?.reduce((s, p) => s + p.uses, 0) ?? 0;

  return (
    <Card
      title={
        <span className="row">
          <BarChart3 size={17} /> Lượt tiền vào
        </span>
      }
      description={points ? `${total.toLocaleString('vi-VN')} lượt trong khoảng đang xem — mỗi giao dịch tiền vào một lượt` : 'Mỗi giao dịch tiền vào một lượt'}
      actions={
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Segmented<UsageGroup> value={group} onChange={pickGroup} items={USAGE_GROUPS} />
          <div style={{ width: 140 }}>
            <Select value={range} onChange={(e) => setRange(e.target.value as typeof range)} aria-label="Khoảng thời gian">
              {RANGES[group].map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      }
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {points && (
        <div style={{ opacity: pending ? 0.6 : 1 }}>
          <UsageTable points={points} group={group} maxHeight={360} fee={{ label: 'Phí', render: fee }} />
        </div>
      )}
      {!points && !error && <p className="muted">Đang tải…</p>}
    </Card>
  );
}
