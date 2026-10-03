import { useState } from 'react';
import { Save } from 'lucide-react';
import type { CashEntryType, CashMethod } from '@pos/shared-types';
import { Alert, Button, Field, FormGrid, Input, Modal, MoneyInput, Segmented, Stack, useToast } from '../../ui';

/** Gợi ý khoản mục; vẫn gõ tự do được. */
export const CATEGORY_SUGGESTIONS: Record<CashEntryType, string[]> = {
  income: ['Sửa chữa / Dịch vụ', 'Cài đặt phần mềm', 'Thu nợ khách', 'Góp vốn', 'Khác'],
  expense: ['Nhập hàng', 'Tiền điện / nước', 'Mặt bằng', 'Lương nhân viên', 'Vận chuyển', 'Internet / điện thoại', 'Khác'],
};

interface Props {
  type: CashEntryType;
  onClose: () => void;
  onSaved: () => void;
}

/** "2026-10-03T08:30" theo giờ máy, cho <input type="datetime-local">. */
function localNow(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function CashEntryModal({ type, onClose, onSaved }: Props) {
  const toast = useToast();
  const [amount, setAmount] = useState(0);
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState<CashMethod>('cash');
  const [note, setNote] = useState('');
  const [occurredAt, setOccurredAt] = useState(localNow);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isIncome = type === 'income';

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await window.pos.cashbook.create({
        type,
        amount,
        category,
        method,
        note,
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : null,
      });
      toast.success(isIncome ? 'Đã lập phiếu thu' : 'Đã lập phiếu chi', `${category} · ${amount.toLocaleString('vi-VN')} ₫`);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isIncome ? 'Lập phiếu thu' : 'Lập phiếu chi'}
      subtitle={isIncome ? 'Khoản thu ngoài bán hàng (sửa chữa, dịch vụ…)' : 'Chi phí của cửa hàng'}
      size="md"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant={isIncome ? 'success' : 'danger'} icon={Save} loading={saving}>
            {isIncome ? 'Lưu phiếu thu' : 'Lưu phiếu chi'}
          </Button>
        </>
      }
    >
      <Stack gap={18}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Số tiền" required>
            <MoneyInput autoFocus size="lg" value={amount} onChange={setAmount} />
          </Field>
          <Field label="Hình thức">
            <Segmented
              value={method}
              onChange={setMethod}
              items={[
                { id: 'cash', label: 'Tiền mặt' },
                { id: 'bank', label: 'Chuyển khoản' },
              ]}
            />
          </Field>
          <Field label="Khoản mục" required full>
            <Input list="cash-categories" value={category} placeholder="Chọn hoặc gõ khoản mục" onChange={(e) => setCategory(e.target.value)} />
            <datalist id="cash-categories">
              {CATEGORY_SUGGESTIONS[type].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <div className="span-all cash-chips-row">
            {CATEGORY_SUGGESTIONS[type].map((c) => (
              <button key={c} type="button" className={`chip${category === c ? ' chip--on' : ''}`} onClick={() => setCategory(c)}>
                {c}
              </button>
            ))}
          </div>
          <Field label="Thời gian">
            <Input type="datetime-local" value={occurredAt} max={localNow()} onChange={(e) => setOccurredAt(e.target.value)} />
          </Field>
          <Field label="Ghi chú">
            <Input value={note} placeholder="VD: tiền điện tháng 9" onChange={(e) => setNote(e.target.value)} />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}
