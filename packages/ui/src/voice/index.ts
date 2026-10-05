/**
 * Phát câu loa báo tiền bằng đoạn âm thu sẵn (giọng nữ) — mã đoạn âm: bankVoiceClips() của @pos/shared-types.
 * Đoạn âm nhúng sẵn trong bundle (tải lười, ~0,7 MB) → không cần giọng đọc của máy, không cần mạng.
 * Câu sau xếp hàng sau câu đang đọc, không đè lên nhau.
 */

let ctx: AudioContext | null = null;
let clips: Promise<Readonly<Record<string, string>>> | null = null;
const buffers = new Map<string, Promise<AudioBuffer>>();
/** Thời điểm (theo ctx.currentTime) câu đang xếp hàng đọc xong. */
let busyUntil = 0;

function audio(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}

function buffer(id: string): Promise<AudioBuffer> {
  let b = buffers.get(id);
  if (!b) {
    clips ??= import('./clips').then((m) => m.CLIPS);
    b = clips.then(async (all) => {
      const url = all[id];
      if (!url) throw new Error(`Không có đoạn âm ${id}`);
      // Tự giải base64 thay vì fetch(data:…): CSP của app (connect-src) chặn fetch data URL
      const bin = atob(url.slice(url.indexOf(',') + 1));
      return audio().decodeAudioData(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer);
    });
    b.catch(() => buffers.delete(id));
    buffers.set(id, b);
  }
  return b;
}

/** Nghỉ sau mỗi đoạn: sau tiếng "ting" và hết một câu (… đồng) nghỉ lâu hơn, giữa các đoạn trong câu gần như liền. */
const pauseAfter = (id: string) => (id === 'ting' ? 0.12 : id === 'dong' ? 0.3 : 0.015);

/** Giải mã sẵn các đoạn hay dùng (gọi lúc mở app) để lần đọc đầu không bị trễ. */
export function preloadVoice(): void {
  for (const id of ['ting', 'da_nhan', 'dong', 'nghin', 'trieu']) void buffer(id).catch(() => {});
}

/** Đọc chuỗi đoạn âm; trả về khi đọc xong. `volume` 0–1. */
export async function playClips(ids: string[], volume = 1): Promise<void> {
  const ac = audio();
  if (ac.state === 'suspended') await ac.resume().catch(() => {});
  const bufs = await Promise.all(ids.map(buffer));
  const gain = ac.createGain();
  gain.gain.value = volume;
  gain.connect(ac.destination);
  let t = Math.max(ac.currentTime + 0.05, busyUntil);
  bufs.forEach((b, i) => {
    const src = ac.createBufferSource();
    src.buffer = b;
    src.connect(gain);
    src.start(t);
    t += b.duration + pauseAfter(ids[i]!);
  });
  busyUntil = t;
  await new Promise((r) => setTimeout(r, (t - ac.currentTime) * 1000));
}
