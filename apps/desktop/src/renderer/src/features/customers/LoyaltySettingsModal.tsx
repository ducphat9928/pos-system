import { useState } from 'react';
import { Plus, Save, X } from 'lucide-react';
import { cleanLoyalty, LOYALTY_DEFAULTS, type LoyaltySettings } from '@shared/loyalty';
import { Alert, Button, Checkbox, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Stack, formatVnd, useToast } from '@pos/ui';
import { useShopSettings } from '../../hooks/useShopSettings';

/** Chủ shop cài tích điểm: tỉ lệ tích, giá trị điểm khi đổi, giới hạn đổi, hạng thẻ theo tổng chi tiêu. */
export function LoyaltySettingsModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { settings, save } = useShopSettings();
  const [form, setForm] = useState<LoyaltySettings>(settings?.loyalty ?? LOYALTY_DEFAULTS);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof LoyaltySettings>(k: K, v: LoyaltySettings[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };
  const setTier = (i: number, patch: Partial<LoyaltySettings['tiers'][number]>) =>
    set(
      'tiers',
      form.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)),
    );

  const submit = async () => {
    if (!settings || saving) return;
    try {
      cleanLoyalty(form); // báo lỗi ngay, không cần đợi máy
    } catch (e) {
      return setError((e as Error).message);
    }
    setSaving(true);
    try {
      await save({ ...settings, loyalty: form });
      toast.success('Đã lưu cài đặt tích điểm');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // Ví dụ minh hoạ cho chủ shop dễ hình dung
  const sample = 100_000;
  const samplePoints = Math.floor(sample / Math.max(1, form.earnAmount));
  const backPercent = form.earnAmount > 0 ? Math.round((form.pointValue / form.earnAmount) * 1000) / 10 : 0;

  return (
    <Modal
      title="Cài đặt tích điểm"
      subtitle="Áp dụng cho mọi máy của cửa hàng"
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>Huỷ</Button>
          <span className="spacer" />
          <Button variant="primary" icon={Save} loading={saving} type="submit">
            Lưu
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Checkbox checked={form.enabled} onChange={(v) => set('enabled', v)} label="Bật tích điểm cho khách hàng (chọn khách khi thanh toán là tự cộng điểm)" />
        {error && <Alert>{error}</Alert>}

        <FormGrid>
          <Field label="Khách trả bao nhiêu được 1 điểm" hint="Tính trên số tiền khách thực trả (sau giảm giá)">
            <MoneyInput value={form.earnAmount} onChange={(v) => set('earnAmount', v)} />
          </Field>
          <Field label="1 điểm đổi được" hint="Số tiền trừ vào đơn khi khách dùng điểm">
            <MoneyInput value={form.pointValue} onChange={(v) => set('pointValue', v)} />
          </Field>
          <Field label="Đổi tối thiểu (điểm)">
            <NumberInput value={form.minRedeem} min={1} onChange={(v) => set('minRedeem', v)} />
          </Field>
          <Field label="Điểm trừ tối đa (% số phải trả)">
            <NumberInput value={form.maxRedeemPercent} min={1} max={100} onChange={(v) => set('maxRedeemPercent', v)} />
          </Field>
        </FormGrid>
        <Alert tone="info">
          Ví dụ: khách trả {formatVnd(sample)} ₫ → được <b>{samplePoints} điểm</b> = {formatVnd(samplePoints * form.pointValue)} ₫ cho lần sau (hoàn lại khoảng {backPercent}%).
        </Alert>

        <div>
          <div className="ui-field__label" style={{ marginBottom: 6 }}>
            Hạng thẻ theo tổng chi tiêu
          </div>
          <p className="muted" style={{ margin: '0 0 8px', fontSize: 13 }}>
            Khách đạt mức chi tiêu thì lên hạng; ưu đãi % tự trừ vào tạm tính khi chọn khách ở màn thanh toán (0% = không giảm).
          </p>
          <Stack gap={8}>
            {form.tiers.map((t, i) => (
              <div className="loyalty-tier" key={i}>
                <Input value={t.name} maxLength={30} placeholder="Tên hạng" aria-label="Tên hạng" onChange={(e) => setTier(i, { name: e.target.value })} />
                <MoneyInput value={t.minSpent} aria-label="Chi tiêu từ" onChange={(v) => setTier(i, { minSpent: v })} />
                <div className="loyalty-tier__pct">
                  <NumberInput value={t.discountPercent} max={50} aria-label="Ưu đãi %" onChange={(v) => setTier(i, { discountPercent: v })} />
                  <span className="muted">%</span>
                </div>
                <IconButton icon={X} label="Xoá hạng" onClick={() => set('tiers', form.tiers.filter((_, j) => j !== i))} />
              </div>
            ))}
            {form.tiers.length < 6 && (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Plus}
                  onClick={() => set('tiers', [...form.tiers, { name: '', minSpent: (form.tiers.at(-1)?.minSpent ?? 0) + 5_000_000, discountPercent: 0 }])}
                >
                  Thêm hạng
                </Button>
              </div>
            )}
          </Stack>
        </div>
      </Stack>
    </Modal>
  );
}
