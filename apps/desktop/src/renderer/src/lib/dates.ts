export interface DateRange {
  from: string;
  to: string;
}

/** [đầu ngày, đầu ngày hôm sau) theo giờ máy, trả về ISO UTC để so với created_at/paid_at trong DB. */
export function todayRange(now = new Date()): DateRange {
  return daysRange(1, now);
}

/** `days` ngày gần nhất tính cả hôm nay; offset = 1 nghĩa là lùi thêm 1 ngày (vd hôm qua). */
export function daysRange(days: number, now = new Date(), offset = 0): DateRange {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - offset);
  const start = new Date(end);
  start.setDate(start.getDate() - days);
  return { from: start.toISOString(), to: end.toISOString() };
}

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'all';

export const RANGE_PRESETS: { id: RangePreset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: 'yesterday', label: 'Hôm qua' },
  { id: '7d', label: '7 ngày' },
  { id: '30d', label: '30 ngày' },
  { id: 'all', label: 'Tất cả' },
];

export function presetRange(preset: RangePreset): Partial<DateRange> {
  switch (preset) {
    case 'today':
      return daysRange(1);
    case 'yesterday':
      return daysRange(1, new Date(), 1);
    case '7d':
      return daysRange(7);
    case '30d':
      return daysRange(30);
    case 'all':
      return {};
  }
}
