import { useCallback, useEffect, useState } from 'react';
import { BatteryCharging, Rocket, Volume2 } from 'lucide-react';
import { Badge, Button, Card, Checkbox, Field, Select, Stack, useToast } from '@pos/ui';
import { bankVoiceClips } from '@pos/shared-types';
import { playClips } from '@pos/ui/voice';
import { isNative, PosPush, type PosPushStatus } from '../native';
import { getVoicePrefs, registerPush, setVoicePrefs, type PushState, type VoicePrefs } from '../voice';
import { useFeature } from '../../../desktop/src/renderer/src/hooks/useLicense';

const SAMPLE = bankVoiceClips(150_000);

/** Hướng dẫn cho chạy nền theo hãng — các hãng này hay tự tắt app khi tắt màn hình. */
function autostartGuide(m: string): string {
  if (/xiaomi|redmi|poco/.test(m)) return 'Xiaomi: bật “Tự khởi động” cho Mở Hàng, rồi Pin → Không giới hạn. Nên khoá app trong màn đa nhiệm (giữ thẻ app → biểu tượng ổ khoá).';
  if (/oppo|realme|oneplus/.test(m)) return 'Oppo / Realme: bật “Cho phép tự khởi động” và “Cho phép hoạt động nền” cho Mở Hàng (Pin → Quản lý mức tiêu thụ pin ứng dụng).';
  if (/vivo|iqoo/.test(m)) return 'Vivo: bật “Tự khởi động” và Pin → “Mức tiêu thụ pin nền cao” cho Mở Hàng.';
  if (/samsung/.test(m)) return 'Samsung: Pin → Giới hạn sử dụng ở chế độ nền → “Ứng dụng không bao giờ ngủ” → thêm Mở Hàng.';
  if (/huawei|honor/.test(m)) return 'Huawei / Honor: Pin → Khởi chạy ứng dụng → Mở Hàng: tắt “Quản lý tự động”, bật cả 3 mục.';
  return 'Trong thông tin ứng dụng Mở Hàng: cho phép chạy nền, không giới hạn pin.';
}

/**
 * Tab Thêm: loa đọc "Đã nhận … đồng" khi khách chuyển khoản; bản APK đọc cả khi tắt màn hình.
 * Kết nối ngân hàng là dịch vụ thêm (phí bên trung gian do shop trả) → gói chưa có thì ẩn thẻ, không nhắc nâng gói.
 */
export function VoiceCard() {
  const toast = useToast();
  const tts = useFeature('tts');
  const [prefs, setPrefs] = useState<VoicePrefs>(getVoicePrefs);
  const [push, setPush] = useState<PushState | null>(null);
  const [status, setStatus] = useState<PosPushStatus | null>(null);

  const refresh = useCallback(() => {
    if (!isNative) return;
    void PosPush.status().then(setStatus, () => undefined);
  }, []);

  useEffect(() => {
    if (!isNative) return;
    void registerPush().then(setPush);
    refresh();
    // Quay lại từ màn cài đặt pin → đọc lại trạng thái
    const onShow = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);

  const update = (patch: Partial<VoicePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setVoicePrefs(next);
  };

  if (!tts) return null;

  const run = (fn: () => Promise<unknown>) => () => void fn().catch((err: Error) => toast.error(err.message));

  return (
    <Card
      title={
        <span className="row">
          <Volume2 size={18} /> Loa báo tiền
        </span>
      }
      actions={
        <Button size="sm" variant="secondary" icon={Volume2} disabled={!tts} onClick={run(() => playClips(['ting', ...SAMPLE], prefs.volume))}>
          Đọc thử
        </Button>
      }
    >
      <Stack gap={10}>
        <Checkbox checked={prefs.enabled && tts} disabled={!tts} onChange={(enabled) => update({ enabled })} label="Đọc “Đã nhận … đồng” khi khách chuyển khoản" />
        <Field label="Âm lượng">
          <Select value={String(prefs.volume)} onChange={(e) => update({ volume: Number(e.target.value) })} disabled={!prefs.enabled || !tts}>
            <option value="1">To</option>
            <option value="0.7">Vừa</option>
            <option value="0.4">Nhỏ</option>
          </Select>
        </Field>

        {isNative && tts && prefs.enabled && (
          <Stack gap={8}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <b>Khi tắt màn hình:</b>
              {push === 'registered' ? (
                <Badge tone="success">Đang nhận</Badge>
              ) : push === 'not_configured' ? (
                <Badge tone="neutral">Bản app chưa hỗ trợ</Badge>
              ) : push === 'failed' ? (
                <Badge tone="warning">Chưa kết nối máy chủ</Badge>
              ) : (
                <Badge tone="neutral">Đang kiểm tra…</Badge>
              )}
            </div>
            {push === 'not_configured' ? (
              <div className="m-muted m-small">Bản app này chỉ đọc khi đang mở trên màn hình. Liên hệ nhà cung cấp để cập nhật bản có loa chạy nền.</div>
            ) : (
              <>
                <div className="m-muted m-small">
                  Để loa vẫn đọc khi tắt màn hình hoặc đang dùng app khác, cho phép Mở Hàng chạy nền. {status && autostartGuide(status.manufacturer)}
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {status?.ignoringBattery ? (
                    <Badge tone="success">Đã bỏ giới hạn pin</Badge>
                  ) : (
                    <Button size="sm" icon={BatteryCharging} onClick={run(() => PosPush.openBatterySettings())}>
                      Bỏ giới hạn pin
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" icon={Rocket} onClick={run(() => PosPush.openAutostartSettings())}>
                    Mở cài đặt tự khởi động
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Volume2}
                    onClick={run(async () => {
                      const r = await PosPush.testVoice({ clips: ['ting', ...SAMPLE] });
                      if (!r.ok) toast.error('Không phát được loa — kiểm tra âm lượng nhạc / phương tiện của máy');
                    })}
                  >
                    Thử loa nền
                  </Button>
                </div>
              </>
            )}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
