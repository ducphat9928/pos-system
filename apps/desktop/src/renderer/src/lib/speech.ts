/**
 * Loa đọc tiền: mặc định đọc bằng đoạn âm giọng nữ thu sẵn (@pos/ui/voice) — máy nào cũng đọc được, không cần cài gì.
 * Người dùng có thể chọn giọng đọc của Windows (speechSynthesis) thay thế; câu tự do ("Bàn 5 gọi món") luôn dùng giọng Windows,
 * máy chưa cài giọng tiếng Việt → phát tiếng "ting" thay vì đọc sai bằng giọng tiếng Anh.
 * Cài đặt loa theo từng máy → lưu localStorage của máy này.
 */
import { voiceClipsText, type VoiceClip } from '@pos/shared-types';
import { playClips } from '@pos/ui/voice';

export interface SpeakerPrefs {
  enabled: boolean;
  /** voiceURI giọng Windows đã chọn; '' = giọng nữ có sẵn của app (câu tự do: giọng tiếng Việt đầu tiên của Windows). */
  voiceURI: string;
  /** 0–1 */
  volume: number;
  /** 0.5–1.5 */
  rate: number;
  /** 0–2, chỉ áp cho giọng Windows; > 1 = giọng cao, trong hơn (Windows chỉ có giọng tiếng Việt nam "An"). */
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

export type AnnounceResult = 'clips' | 'voice' | 'chime' | 'off';

/** Đọc câu báo tiền (mã đoạn âm: bankVoiceClips). Chưa chọn giọng Windows / giọng đã chọn không còn → giọng nữ có sẵn. */
export async function announceMoney(clips: VoiceClip[], prefs = getSpeakerPrefs()): Promise<AnnounceResult> {
  if (!prefs.enabled) return 'off';
  const windowsVoice = prefs.voiceURI ? (await loadVoices()).find((v) => v.voiceURI === prefs.voiceURI && isVietnamese(v)) : undefined;
  if (windowsVoice) return announce(voiceClipsText(clips), prefs);
  playClips(['ting', ...clips], prefs.volume).catch((err: unknown) => {
    console.warn('[speech] không phát được đoạn âm, dùng giọng Windows', err);
    void announce(voiceClipsText(clips), prefs);
  });
  return 'clips';
}

/**
 * Đọc câu tự do bằng giọng Windows (xếp hàng sau câu đang đọc). Trả về 'voice' | 'chime' | 'off' để UI báo cho người dùng.
 */
export async function announce(text: string, prefs = getSpeakerPrefs()): Promise<AnnounceResult> {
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
