/**
 * Loa đọc tiền: dùng giọng đọc có sẵn của Windows (speechSynthesis).
 * Máy chưa cài giọng tiếng Việt → phát tiếng "ting" thay vì đọc sai bằng giọng tiếng Anh.
 * Cài đặt loa theo từng máy → lưu localStorage của máy này.
 */

export interface SpeakerPrefs {
  enabled: boolean;
  /** voiceURI đã chọn; '' = tự chọn giọng tiếng Việt đầu tiên. */
  voiceURI: string;
  /** 0–1 */
  volume: number;
  /** 0.5–1.5 */
  rate: number;
  /** 0–2; > 1 = giọng cao, trong hơn (Windows chỉ có giọng tiếng Việt nam "An"). */
  pitch: number;
}

const KEY = 'pos.speaker';
const DEFAULTS: SpeakerPrefs = { enabled: true, voiceURI: '', volume: 1, rate: 1, pitch: 1 };

export function getSpeakerPrefs(): SpeakerPrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SpeakerPrefs>) };
  } catch {
    return DEFAULTS;
  }
}

export function setSpeakerPrefs(p: SpeakerPrefs): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

/** Danh sách giọng (có thể rỗng lúc đầu — Chromium nạp giọng bất đồng bộ). */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

export const isVietnamese = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().startsWith('vi');

async function pickVoice(prefs: SpeakerPrefs): Promise<SpeechSynthesisVoice | null> {
  const voices = await loadVoices();
  return voices.find((v) => v.voiceURI === prefs.voiceURI) ?? voices.find(isVietnamese) ?? null;
}

let audio: AudioContext | null = null;

/** Tiếng "ting ting" ngắn. */
export function chime(volume = 1): void {
  audio ??= new AudioContext();
  const ctx = audio;
  [0, 0.18].forEach((offset, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = i === 0 ? 1320 : 1760;
    const t = ctx.currentTime + offset;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4 * volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.55);
  });
}

/**
 * Đọc câu (xếp hàng sau câu đang đọc). Trả về 'voice' | 'chime' | 'off' để UI báo cho người dùng.
 */
export async function announce(text: string, prefs = getSpeakerPrefs()): Promise<'voice' | 'chime' | 'off'> {
  if (!prefs.enabled) return 'off';
  const voice = await pickVoice(prefs);
  if (!voice || !isVietnamese(voice)) {
    chime(prefs.volume);
    return 'chime';
  }
  chime(prefs.volume * 0.6);
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.volume = prefs.volume;
  u.rate = prefs.rate;
  u.pitch = prefs.pitch;
  setTimeout(() => speechSynthesis.speak(u), 600); // đợi tiếng "ting" xong
  return 'voice';
}
