/**
 * Đọc số thành chữ tiếng Việt cho loa báo tiền: 1250000 → "một triệu hai trăm năm mươi nghìn".
 * Quy tắc: "mốt" (21), "tư" (24), "lăm" (15, 25), "linh" (105), "không trăm" ở nhóm giữa (1.005.000).
 */
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'] as const;

/** Một nhóm 3 chữ số. `full`: nhóm không đứng đầu → đọc cả "không trăm", "linh". */
function readGroup(n: number, full: boolean): string[] {
  const h = Math.floor(n / 100);
  const t = Math.floor(n / 10) % 10;
  const u = n % 10;
  const w: string[] = [];
  if (h > 0 || full) w.push(DIGITS[h]!, 'trăm');
  if (t > 1) {
    w.push(DIGITS[t]!, 'mươi');
    if (u === 1) w.push('mốt');
    else if (u === 4) w.push('tư');
    else if (u === 5) w.push('lăm');
    else if (u > 0) w.push(DIGITS[u]!);
  } else if (t === 1) {
    w.push('mười');
    if (u === 5) w.push('lăm');
    else if (u > 0) w.push(DIGITS[u]!);
  } else if (u > 0) {
    if (h > 0 || full) w.push('linh');
    w.push(DIGITS[u]!);
  }
  return w;
}

const UNITS = ['', 'nghìn', 'triệu'] as const;

/** Số < 1 tỷ. `leading`: là phần đầu của cả số (nhóm đầu không đọc "không trăm"). */
function readBelowBillion(n: number, leading: boolean): string[] {
  const groups = [Math.floor(n / 1_000_000), Math.floor(n / 1000) % 1000, n % 1000];
  const w: string[] = [];
  let started = !leading;
  groups.forEach((g, i) => {
    if (g === 0) return;
    w.push(...readGroup(g, started));
    const unit = UNITS[2 - i];
    if (unit) w.push(unit);
    started = true;
  });
  return w;
}

export function readVietnameseNumber(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Chỉ đọc số nguyên không âm');
  if (n === 0) return 'không';
  const words: string[] = [];
  const read = (x: number, leading: boolean): void => {
    if (x >= 1_000_000_000) {
      read(Math.floor(x / 1_000_000_000), leading);
      words.push('tỷ');
      const rest = x % 1_000_000_000;
      if (rest > 0) words.push(...readBelowBillion(rest, false));
    } else words.push(...readBelowBillion(x, leading));
  };
  read(n, true);
  return words.join(' ');
}

/** "Đã nhận một trăm năm mươi nghìn đồng" */
export const readVnd = (amount: number) => `${readVietnameseNumber(amount)} đồng`;
