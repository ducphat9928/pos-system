/**
 * Loa báo tiền bằng đoạn âm thu sẵn (giọng nữ, giống loa Thần Tài): câu đọc = chuỗi mã đoạn âm.
 * Desktop/mobile phát bằng Web Audio (@pos/ui/voice), app Android phát bằng code Java khi app chạy nền
 * (máy chủ gửi sẵn chuỗi mã trong thông báo đẩy) → mọi nơi đọc giống nhau, không cần giọng đọc của máy.
 *
 * Mỗi nhóm 3 chữ số đọc bằng tối đa 2 đoạn: "năm trăm" + "bốn mươi lăm" — ít chỗ nối nên nghe liền mạch hơn đọc từng chữ.
 * Quy tắc giống readVietnameseNumber (money-words.ts): mốt, tư, lăm, linh, "không trăm" ở nhóm giữa.
 */

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'] as const;

/** 0–99 đọc như hai chữ số cuối của một nhóm (0 → "không", 5 → "năm", 25 → "hai mươi lăm"). */
function readTens(n: number): string {
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 0) return DIGITS[u]!;
  const head = t === 1 ? 'mười' : `${DIGITS[t]} mươi`;
  if (u === 0) return head;
  if (u === 5) return `${head} lăm`;
  if (t > 1 && u === 1) return `${head} mốt`;
  if (t > 1 && u === 4) return `${head} tư`;
  return `${head} ${DIGITS[u]}`;
}

/** Mã đoạn âm → câu đọc (cũng là tên file: <mã>.mp3). */
export const VOICE_CLIP_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ...Object.fromEntries(Array.from({ length: 100 }, (_, n) => [`n${n}`, readTens(n)])),
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`l${i + 1}`, `linh ${DIGITS[i + 1]}`])),
  ...Object.fromEntries(DIGITS.map((d, h) => [`h${h}`, `${d} trăm`])),
  nghin: 'nghìn',
  trieu: 'triệu',
  ty: 'tỷ',
  dong: 'đồng',
  da_nhan: 'Đã nhận',
  con_thieu: 'Đơn còn thiếu',
});

export type VoiceClip = string;

/** Một nhóm 3 chữ số. `full`: nhóm không đứng đầu → đọc cả "không trăm", "linh". */
function groupClips(n: number, full: boolean): VoiceClip[] {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const out: VoiceClip[] = [];
  if (h > 0 || full) out.push(`h${h}`);
  if (rest >= 10) out.push(`n${rest}`);
  else if (rest > 0) out.push(h > 0 || full ? `l${rest}` : `n${rest}`);
  return out;
}

const UNITS = ['', 'nghin', 'trieu'] as const;

function belowBillionClips(n: number, leading: boolean): VoiceClip[] {
  const groups = [Math.floor(n / 1_000_000), Math.floor(n / 1000) % 1000, n % 1000];
  const out: VoiceClip[] = [];
  let started = !leading;
  groups.forEach((g, i) => {
    if (g === 0) return;
    out.push(...groupClips(g, started));
    const unit = UNITS[2 - i];
    if (unit) out.push(unit);
    started = true;
  });
  return out;
}

/** Số nguyên không âm → chuỗi mã đoạn âm (đọc giống readVietnameseNumber). */
export function numberClips(n: number): VoiceClip[] {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Chỉ đọc số nguyên không âm');
  if (n === 0) return ['n0'];
  const out: VoiceClip[] = [];
  const read = (x: number, leading: boolean): void => {
    if (x >= 1_000_000_000) {
      read(Math.floor(x / 1_000_000_000), leading);
      out.push('ty');
      const rest = x % 1_000_000_000;
      if (rest > 0) out.push(...belowBillionClips(rest, false));
    } else out.push(...belowBillionClips(x, leading));
  };
  read(n, true);
  return out;
}

/** "Đã nhận … đồng[. Đơn còn thiếu … đồng]" — câu loa đọc khi tiền vào (giống speechFor của desktop). */
export function bankVoiceClips(amount: number, shortBy?: number | null): VoiceClip[] {
  const out = ['da_nhan', ...numberClips(amount), 'dong'];
  if (shortBy && shortBy > 0) out.push('con_thieu', ...numberClips(shortBy), 'dong');
  return out;
}

/** Ghép lại thành câu (giọng Windows đọc / hiện chữ); "Đơn còn thiếu" là câu mới. */
export const voiceClipsText = (clips: VoiceClip[]) =>
  clips.map((c, i) => `${i === 0 ? '' : c === 'con_thieu' ? '. ' : ' '}${VOICE_CLIP_TEXT[c] ?? c}`).join('');
