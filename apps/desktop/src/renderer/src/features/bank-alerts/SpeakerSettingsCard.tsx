import { useEffect, useState } from 'react';
import { Landmark, Volume2 } from 'lucide-react';
import type { BankFeedStatus } from '@shared/ipc';
import { Alert, Badge, Button, Card, Checkbox, Field, FormGrid, Select, Stack } from '@pos/ui';
import { useFeature } from '../../hooks/useLicense';
import { formatDateTime } from '../../lib/format';
import { bankVoiceClips } from '@pos/shared-types';
import { announceMoney, getSpeakerPrefs, isVietnamese, loadVoices, setSpeakerPrefs, type AnnounceResult, type SpeakerPrefs } from '../../lib/speech';

const SAMPLE = bankVoiceClips(150_000);

/** Cài đặt loa đọc tiền + trạng thái webhook ngân hàng (theo từng máy). */
export function SpeakerSettingsCard() {
  const [prefs, setPrefs] = useState<SpeakerPrefs>(getSpeakerPrefs);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [feed, setFeed] = useState<BankFeedStatus | null>(null);
  const [tested, setTested] = useState<AnnounceResult | null>(null);
  const tts = useFeature('tts');
  const bankWebhook = useFeature('bankWebhook');

  useEffect(() => {
    void loadVoices().then(setVoices);
    const load = () => void window.pos.bank.status().then(setFeed);
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const update = (patch: Partial<SpeakerPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSpeakerPrefs(next);
  };

  const viVoices = voices.filter(isVietnamese);
  // Giọng nữ có sẵn: đoạn âm thu sẵn, không chỉnh được tốc độ / độ cao (chỉ áp cho giọng Windows)
  const builtin = !viVoices.some((v) => v.voiceURI === prefs.voiceURI);

  return (
    <Card
      title={
        <span className="row">
          <Volume2 size={18} /> Loa đọc tiền chuyển khoản
        </span>
      }
      description="Tiền khách chuyển vào tài khoản bán hàng → đọc “Đã nhận … đồng” và tự xác nhận đơn"
      actions={
        <Button size="sm" icon={Volume2} disabled={!tts} onClick={() => void announceMoney(SAMPLE, { ...prefs, enabled: true }).then(setTested)}>
          Đọc thử
        </Button>
      }
    >
      <Stack gap={14}>
        {(!tts || !bankWebhook) && (
          <Alert tone="info">
            Gói hiện tại chưa có {!bankWebhook ? 'tự xác nhận đơn khi tiền về' : ''}
            {!bankWebhook && !tts ? ' và ' : ''}
            {!tts ? 'loa đọc tiền' : ''} — có ở gói Bán lẻ Nâng cao. Đơn chuyển khoản vẫn xác nhận bằng nút “Đã nhận tiền”.
          </Alert>
        )}
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <Landmark size={16} />
          <span>Webhook ngân hàng:</span>
          {feed?.configured === true ? (
            <Badge tone="success">{feed.realtime ? 'Đang nhận · tức thì' : 'Đang nhận'}</Badge>
          ) : feed?.configured === false ? (
            <Badge tone="neutral">Chưa bật</Badge>
          ) : (
            <Badge tone="warning">Chưa kết nối máy chủ</Badge>
          )}
          {feed?.lastOkAt && <span className="muted" style={{ fontSize: 12.5 }}>kiểm tra lúc {formatDateTime(feed.lastOkAt)}</span>}
        </div>
        {feed?.configured === false && (
          <Alert tone="info">Shop chưa bật webhook ngân hàng — liên hệ nhà cung cấp phần mềm để bật. Trong lúc chờ, đơn chuyển khoản vẫn xác nhận bằng nút “Đã nhận tiền”.</Alert>
        )}
        {feed?.lastError && feed.configured !== null && <Alert tone="warning">Mất kết nối máy chủ: {feed.lastError}. Đơn sẽ tự xác nhận khi có mạng lại.</Alert>}

        <Checkbox checked={prefs.enabled && tts} disabled={!tts} onChange={(enabled) => update({ enabled })} label="Bật loa đọc tiền trên máy này" />
        <FormGrid>
          <Field label="Giọng đọc">
            <Select value={prefs.voiceURI} onChange={(e) => update({ voiceURI: e.target.value })} disabled={!prefs.enabled || !tts}>
              <option value="">Giọng nữ có sẵn (khuyên dùng)</option>
              {viVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  Windows · {v.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Âm lượng">
            <Select value={String(prefs.volume)} onChange={(e) => update({ volume: Number(e.target.value) })} disabled={!prefs.enabled || !tts}>
              <option value="1">To</option>
              <option value="0.7">Vừa</option>
              <option value="0.4">Nhỏ</option>
            </Select>
          </Field>
          <Field label="Tốc độ đọc">
            <Select value={String(prefs.rate)} onChange={(e) => update({ rate: Number(e.target.value) })} disabled={!prefs.enabled || !tts || builtin}>
              <option value="0.8">Chậm</option>
              <option value="1">Bình thường</option>
              <option value="1.2">Nhanh</option>
            </Select>
          </Field>
          <Field label="Độ cao giọng">
            <Select value={String(prefs.pitch)} onChange={(e) => update({ pitch: Number(e.target.value) })} disabled={!prefs.enabled || !tts || builtin}>
              <option value="0.8">Trầm</option>
              <option value="1">Bình thường</option>
              <option value="1.3">Cao</option>
              <option value="1.6">Rất cao</option>
            </Select>
          </Field>
        </FormGrid>
        {voices.length > 0 && viVoices.length === 0 && (
          <Alert tone="info">
            Báo tiền đọc bằng giọng nữ có sẵn của ứng dụng. Riêng thông báo khách gọi món (“Bàn 5 gọi món”) cần giọng đọc tiếng Việt của Windows — máy chưa có nên
            chỉ phát tiếng “ting ting”. Cài thêm: Windows Settings → Time &amp; language → Language &amp; region → Add a language → Tiếng Việt (chọn “Text-to-speech”),
            rồi khởi động lại ứng dụng.
          </Alert>
        )}
        {tested === 'chime' && viVoices.length > 0 && <Alert tone="warning">Giọng đã chọn không phải tiếng Việt — chỉ phát tiếng “ting ting”.</Alert>}
      </Stack>
    </Card>
  );
}
