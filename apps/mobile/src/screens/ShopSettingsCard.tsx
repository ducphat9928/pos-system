import { useState } from 'react';
import { BANKS } from '@pos/shared-types';
import { Button, Card, Field, Input, PhoneInput, Segmented, Select, Stack, useToast } from '@pos/ui';
import type { ShopSettings } from '@shared/ipc';
import type { PaperWidth } from '@shared/receipt';
import { pos } from '../api';
import { getPaperWidth, setPaperWidth } from '../print';

/**
 * Thông tin in trên hoá đơn + tài khoản nhận chuyển khoản của máy này
 * (giống Cài đặt → Cửa hàng ở desktop; mỗi máy lưu riêng như desktop).
 */
export function ShopSettingsCard({ settings, onSaved }: { settings: ShopSettings; onSaved: (s: ShopSettings) => void }) {
  const toast = useToast();
  const [form, setForm] = useState(settings);
  const [paper, setPaper] = useState<PaperWidth>(getPaperWidth);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ShopSettings>(k: K, v: ShopSettings[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setBusy(true);
    try {
      const s = await pos.settings.update(form);
      setForm(s);
      onSaved(s);
      toast.success('Đã lưu');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Cửa hàng & hoá đơn">
      <Stack gap={10}>
        <Field label="Tên cửa hàng (in trên bill)">
          <Input value={form.shopName} onChange={(e) => set('shopName', e.target.value)} />
        </Field>
        <Field label="Điện thoại">
          <PhoneInput value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Địa chỉ">
          <Input value={form.address} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field label="Ngân hàng nhận chuyển khoản">
          <Select value={form.bankBin} onChange={(e) => set('bankBin', e.target.value)}>
            <option value="">— Chưa chọn —</option>
            {BANKS.map((b) => (
              <option key={b.bin} value={b.bin}>
                {b.shortName} — {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Số tài khoản">
          {/* Chữ số và chữ cái (tài khoản ảo / định danh — VietQR cho phép), bỏ dấu cách / ký tự lạ */}
          <Input maxLength={19} autoComplete="off" value={form.bankAccountNo} onChange={(e) => set('bankAccountNo', e.target.value.replace(/[^0-9A-Za-z]/g, ''))} />
        </Field>
        <Field label="Tên chủ tài khoản">
          <Input value={form.bankAccountName} onChange={(e) => set('bankAccountName', e.target.value)} />
        </Field>
        <Field label="Lời cảm ơn cuối bill">
          <Input value={form.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} />
        </Field>
        <Field label="Khổ giấy in">
          <Segmented<'58' | '80'>
            value={String(paper) as '58' | '80'}
            onChange={(v) => {
              const w = Number(v) as PaperWidth;
              setPaper(w);
              setPaperWidth(w);
            }}
            items={[
              { id: '58', label: '58 mm' },
              { id: '80', label: '80 mm' },
            ]}
          />
        </Field>
        <Button loading={busy} onClick={() => void save()}>
          Lưu
        </Button>
      </Stack>
    </Card>
  );
}
