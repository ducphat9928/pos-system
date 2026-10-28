/** Thống kê lượt tiền vào (= lượt tính phí loa đọc tiền) theo ngày / tuần / tháng — dùng chung cho trang tổng và thẻ trong trang shop. */
import type { BankBillingMode, ShopBankSource } from './types';

export type UsageGroup = 'day' | 'week' | 'month';
export const USAGE_GROUPS: { id: UsageGroup; label: string }[] = [
  { id: 'day', label: 'Ngày' },
  { id: 'week', label: 'Tuần' },
  { id: 'month', label: 'Tháng' },
];

export type UsageRangeKey = '7d' | '30d' | '90d' | 'month' | 'lastMonth' | 'year' | 'custom';
export const USAGE_RANGES: { id: UsageRangeKey; label: string }[] = [
  { id: '7d', label: '7 ngày qua' },
  { id: '30d', label: '30 ngày qua' },
  { id: '90d', label: '90 ngày qua' },
  { id: 'month', label: 'Tháng này' },
  { id: 'lastMonth', label: 'Tháng trước' },
  { id: 'year', label: 'Năm nay' },
  { id: 'custom', label: 'Tuỳ chọn…' },
];

export interface UsagePoint {
  /** Ngày đầu kỳ YYYY-MM-DD */
  period: string;
  uses: number;
  amount: number;
}

/** Tháng đã chốt hoá đơn (chỉ khi xem theo tháng). */
export interface UsageBill {
  month: string;
  mode: BankBillingMode;
  uses: number;
  unitPrice: number;
  invoiceCode: string | null;
  total: number | null;
}

export interface UsageRow {
  tenantId: string;
  code: string;
  name: string;
  phone: string | null;
  status: string;
  source: ShopBankSource | null;
  mode: BankBillingMode | null;
  monthlyFee: number;
  perUseFee: number;
  uses: number;
  amount: number;
  lastAt: string | null;
}

const ymd = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** Hôm nay theo giờ Việt Nam (đọc bằng getUTC*). */
function vnToday(): Date {
  const vn = new Date(Date.now() + 7 * 3600_000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
}

export function usageRange(key: Exclude<UsageRangeKey, 'custom'>): { from: string; to: string } {
  const t = vnToday();
  const back = (n: number) => ymd(new Date(t.getTime() - n * 86_400_000));
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  if (key === '7d') return { from: back(6), to: ymd(t) };
  if (key === '90d') return { from: back(89), to: ymd(t) };
  if (key === 'month') return { from: ymd(new Date(Date.UTC(y, m, 1))), to: ymd(t) };
  if (key === 'lastMonth') return { from: ymd(new Date(Date.UTC(y, m - 1, 1))), to: ymd(new Date(Date.UTC(y, m, 0))) };
  if (key === 'year') return { from: `${y}-01-01`, to: ymd(t) };
  return { from: back(29), to: ymd(t) };
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dm = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

/** "2026-10-27" → "T2 27/10/2026" · "Tuần 27/10 – 02/11/2026" · "Tháng 10/2026". */
export function periodLabel(period: string, group: UsageGroup): string {
  const d = new Date(`${period}T00:00:00Z`);
  if (group === 'month') return `Tháng ${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
  if (group === 'week') {
    const end = new Date(d.getTime() + 6 * 86_400_000);
    return `Tuần ${dm(d)} – ${dm(end)}/${end.getUTCFullYear()}`;
  }
  return `${WEEKDAY[d.getUTCDay()]} ${dm(d)}/${d.getUTCFullYear()}`;
}
