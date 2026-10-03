const fmt = new Intl.NumberFormat('vi-VN');

/** 1500000 → "1.500.000" */
export function formatVnd(amount: number): string {
  return fmt.format(amount);
}

/** "1.500.000" / "1500000" / "1,500,000" → 1500000. Chuỗi rỗng → 0. */
export function parseVnd(text: string): number {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}
