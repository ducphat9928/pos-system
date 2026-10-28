/**
 * Loa báo tiền trên điện thoại / máy POS Android.
 * - App đang mở trên màn hình: tiền vào (bank-feed trong Worker) → đọc bằng đoạn âm giọng nữ (@pos/ui/voice), kèm "đơn còn thiếu".
 * - App chạy nền / tắt màn hình (chỉ bản APK): máy chủ gửi tin đẩy Firebase → phần Java đọc (PosMessagingService.java).
 * Cài đặt theo từng máy (localStorage), chép sang phần Java qua PosPush.setVoice.
 */
import { useEffect, useRef } from 'react';
import { bankVoiceClips } from '@pos/shared-types';
import { playClips } from '@pos/ui/voice';
import { pos, posEvents } from './api';
import { isNative, PosPush } from './native';
import { syncBankNotify } from './bank-notify';
import { useFeature } from '../../desktop/src/renderer/src/hooks/useLicense';

export interface VoicePrefs {
  enabled: boolean;
  /** 0–1 */
  volume: number;
}

const KEY = 'pos.voice';
const DEFAULTS: VoicePrefs = { enabled: true, volume: 1 };

export function getVoicePrefs(): VoicePrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<VoicePrefs>) };
  } catch {
    return DEFAULTS;
  }
}

export function setVoicePrefs(p: VoicePrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* chế độ riêng tư */
  }
  if (isNative) void PosPush.setVoice(p).catch(() => undefined);
}

export type PushState = 'web' | 'not_configured' | 'registered' | 'failed';

/** Gửi token Firebase của máy lên máy chủ (mỗi lần mở app — token có thể đổi khi app cập nhật / xoá dữ liệu). */
export async function registerPush(): Promise<PushState> {
  if (!isNative) return 'web';
  try {
    void PosPush.setVoice(getVoicePrefs()).catch(() => undefined);
    const { token } = await PosPush.getToken();
    if (!token) return 'not_configured';
    await pos.app.registerPush(token);
    return 'registered';
  } catch (err) {
    console.warn('[voice] không đăng ký được thông báo đẩy', err);
    return 'failed';
  }
}

/** Đọc "Đã nhận … đồng" khi tiền vào lúc app đang hiện trên màn hình. */
export function useBankVoice(): void {
  const tts = useFeature('tts');
  const ttsRef = useRef(tts);
  ttsRef.current = tts;

  useEffect(() => {
    void registerPush();
    // Đọc thông báo MB: chép license xuống phần Java lúc mở app và mỗi lần quay lại (đăng xuất / đổi shop)
    void syncBankNotify();
    const onShow = () => document.visibilityState === 'visible' && void syncBankNotify();
    document.addEventListener('visibilitychange', onShow);
    const off = posEvents.onBankEvent((e) => {
      const prefs = getVoicePrefs();
      // Chạy nền thì phần Java đọc theo tin đẩy — không đọc trùng
      if (!e.fresh || !ttsRef.current || !prefs.enabled || document.visibilityState !== 'visible') return;
      const short = e.result === 'short' && e.order ? e.order.order.total - e.order.order.paidAmount : null;
      void playClips(['ting', ...bankVoiceClips(e.amount, short)], prefs.volume).catch((err: unknown) => console.warn('[voice] không phát được', err));
    });
    return () => {
      off();
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
}
