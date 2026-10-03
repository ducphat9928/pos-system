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

/** YYYY-MM-DD theo giờ máy. */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Khoảng ngày tự chọn (YYYY-MM-DD, tính cả hai đầu) → [đầu ngày from, đầu ngày sau to) ISO UTC. */
export function dayRange(from: string, to: string): DateRange {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return { from: new Date(fy, fm - 1, fd).toISOString(), to: new Date(ty, tm - 1, td + 1).toISOString() };
}

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'all' | 'custom';

export const RANGE_PRESETS: { id: RangePreset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: 'yesterday', label: 'Hôm qua' },
  { id: '7d', label: '7 ngày qua' },
  { id: '30d', label: '30 ngày qua' },
  { id: 'month', label: 'Tháng này' },
  { id: 'lastMonth', label: 'Tháng trước' },
  { id: 'all', label: 'Tất cả' },
  { id: 'custom', label: 'Tuỳ chọn…' },
];

/** Khoảng YYYY-MM-DD của một mốc (dùng cho báo cáo và điền sẵn ô "Tuỳ chọn"). */
export function presetDays(preset: Exclude<RangePreset, 'all' | 'custom'>, now = new Date()): { from: string; to: string } {
  const back = (n: number) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  switch (preset) {
    case 'today':
      return { from: back(0), to: back(0) };
    case 'yesterday':
      return { from: back(1), to: back(1) };
    case '7d':
      return { from: back(6), to: back(0) };
    case '30d':
      return { from: back(29), to: back(0) };
    case 'month':
      return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: back(0) };
    case 'lastMonth':
      return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
  }
}

/** Khoảng ISO UTC cho truy vấn đơn / thu chi. `custom` dùng khoảng tự chọn. */
export function presetRange(preset: RangePreset, custom?: { from: string; to: string }): Partial<DateRange> {
  if (preset === 'all') return {};
  if (preset === 'custom') return custom ? dayRange(custom.from, custom.to) : {};
  const d = presetDays(preset);
  return dayRange(d.from, d.to);
}
