import { useState } from 'react';
import { BANKS, phoneError } from '@pos/shared-types';
import { Button, Card, Field, Input, NumberInput, PhoneInput, Segmented, Select, Stack, useFieldErrors, useToast } from '@pos/ui';
import { useFeature } from '../../../desktop/src/renderer/src/hooks/useLicense';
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
  const batchAllowed = useFeature('batchExpiry');
  const fe = useFieldErrors<'phone' | 'bankBin' | 'bankAccountNo' | 'expiryWarnDays'>();
  const set = <K extends keyof ShopSettings>(k: K, v: ShopSettings[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    fe.clear(k as 'phone');
  };

  async function save() {
    const hasBank = !!(form.bankBin || form.bankAccountNo);
    const ok = fe.check({
      phone: phoneError(form.phone),
      bankBin: hasBank && !form.bankBin && 'Chọn ngân hàng nhận tiền',
      bankAccountNo: hasBank && !/^[0-9A-Za-z]{4,19}$/.test(form.bankAccountNo) && 'Số tài khoản phải gồm 4–19 chữ số/chữ cái',
    });
    if (!ok) return toast.error('Kiểm tra lại các ô báo đỏ');
    setBusy(true);
    try {
      const s = await pos.settings.update(form);
      setForm(s);
      onSaved(s);
      toast.success('Đã lưu');
    } catch (err) {
      const msg = (err as Error).message;
      // Lỗi kiểm tra → đúng ô nếu nhận ra
      if (/^Số điện thoại/.test(msg)) fe.setErrors({ phone: msg });
      else if (/ngân hàng|Ngân hàng/.test(msg)) fe.setErrors({ bankBin: msg });
      else if (/^Số tài khoản/.test(msg)) fe.setErrors({ bankAccountNo: msg });
      else if (/cảnh báo hạn dùng/.test(msg)) fe.setErrors({ expiryWarnDays: msg });
      else toast.error(msg);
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
        <Field label="Điện thoại" error={fe.errors.phone}>
          <PhoneInput value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Địa chỉ">
          <Input value={form.address} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field label="Ngân hàng nhận chuyển khoản" error={fe.errors.bankBin}>
          <Select value={form.bankBin} onChange={(e) => set('bankBin', e.target.value)}>
            <option value="">— Chưa chọn —</option>
            {BANKS.map((b) => (
              <option key={b.bin} value={b.bin}>
                {b.shortName} — {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Số tài khoản" error={fe.errors.bankAccountNo}>
          {/* Chữ số và chữ cái (tài khoản ảo / định danh — VietQR cho phép), bỏ dấu cách / ký tự lạ */}
          <Input maxLength={19} autoComplete="off" value={form.bankAccountNo} onChange={(e) => set('bankAccountNo', e.target.value.replace(/[^0-9A-Za-z]/g, ''))} />
        </Field>
        <Field label="Tên chủ tài khoản">
          <Input value={form.bankAccountName} onChange={(e) => set('bankAccountName', e.target.value)} />
        </Field>
        <Field label="Lời cảm ơn cuối bill">
          <Input value={form.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} />
        </Field>
        <Field label="Tên wifi" hint="In cuối hoá đơn cho khách — để trống thì không in">
          <Input value={form.wifiName} maxLength={64} placeholder="Vd: TraSuaMoHang" onChange={(e) => set('wifiName', e.target.value)} />
        </Field>
        <Field label="Mật khẩu wifi" hint="Để trống thì không in dòng mật khẩu">
          <Input value={form.wifiPassword} maxLength={64} placeholder="Vd: 12345678" onChange={(e) => set('wifiPassword', e.target.value)} />
        </Field>
        {batchAllowed && (
          <Field label="Cảnh báo trước hạn dùng (ngày)" error={fe.errors.expiryWarnDays} hint="Sản phẩm quản lý theo lô: báo trước khi lô hết hạn">
            <NumberInput value={form.expiryWarnDays} min={1} max={365} onChange={(v) => set('expiryWarnDays', v)} />
          </Field>
        )}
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
        <Button variant="primary" loading={busy} onClick={() => void save()}>
          Lưu
        </Button>
      </Stack>
    </Card>
  );
}
