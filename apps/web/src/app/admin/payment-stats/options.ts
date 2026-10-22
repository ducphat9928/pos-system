/** Hằng số bộ lọc dùng chung cho trang server và component bộ lọc (không đặt trong file 'use client'). */
export type RangeKey = 'today' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';

export const RANGES: { id: RangeKey; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày qua' },
  { id: '30d', label: '30 ngày qua' },
  { id: 'month', label: 'Tháng này' },
  { id: 'lastMonth', label: 'Tháng trước' },
  { id: 'custom', label: 'Tuỳ chọn…' },
];

export const METHODS = {
  vietqr: 'Chuyển khoản',
  cash: 'Tiền mặt',
  card: 'Thẻ',
  all: 'Mọi hình thức',
} as const;
export type MethodKey = keyof typeof METHODS;
export const SORTS = {
  count: 'Nhiều lượt nhất',
  amount: 'Nhiều tiền nhất',
  share: 'Tỉ lệ cao nhất',
} as const;
export type SortKey = keyof typeof SORTS;

export interface PaymentFilterState {
  range: RangeKey;
  from: string;
  to: string;
  method: MethodKey;
  plan: string;
  search: string;
  min: number;
  sort: SortKey;
}
