/** "12 phút", "1 giờ 05" — thời gian khách đã ngồi. */
export function minutesSince(iso: string): string {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, '0')}`;
}
