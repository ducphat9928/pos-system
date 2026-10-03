/** [đầu ngày, đầu ngày hôm sau) theo giờ máy, trả về ISO UTC để so với created_at/paid_at trong DB. */
export function todayRange(now = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}
