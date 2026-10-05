import { useState } from 'react';
import { Save } from 'lucide-react';
import type { CashEntryType, CashMethod } from '@pos/shared-types';
import { Alert, Button, Field, FormGrid, Input, Modal, MoneyInput, Segmented, Stack, useFieldErrors, useToast } from '@pos/ui';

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
  const fe = useFieldErrors<'amount' | 'category' | 'occurredAt'>();
  const isIncome = type === 'income';

  const save = async () => {
    setError(null);
    const ok = fe.check({
      amount: amount <= 0 && 'Nhập số tiền lớn hơn 0',
      category: !category.trim() && 'Chọn hoặc nhập khoản mục',
      occurredAt: !!occurredAt && new Date(occurredAt).getTime() > Date.now() + 60_000 && 'Không ghi phiếu cho ngày trong tương lai',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const saved = await window.pos.cashbook.create({
        type,
        amount,
        category,
        method,
        note,
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : null,
      });
      const detail = `${category} · ${amount.toLocaleString('vi-VN')} ₫`;
      if (saved.status === 'pending') toast.success('Đã gửi phiếu, chờ chủ cửa hàng duyệt', `${detail} — chỉ tính vào sổ khi được duyệt`);
      else toast.success(isIncome ? 'Đã lập phiếu thu' : 'Đã lập phiếu chi', detail);
      onSaved();
    } catch (e) {
      const msg = (e as Error).message;
      // Lỗi kiểm tra từ máy (repo) → đưa về đúng ô nếu nhận ra
      if (/Số tiền/.test(msg)) fe.setErrors({ amount: msg });
      else if (/khoản mục/.test(msg)) fe.setErrors({ category: msg });
      else if (/Ngày|ngày/.test(msg)) fe.setErrors({ occurredAt: msg });
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const pickCategory = (c: string) => {
    setCategory(c);
    fe.clear('category');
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
          <Field label="Số tiền" required error={fe.errors.amount}>
            <MoneyInput
              autoFocus
              size="lg"
              value={amount}
              onChange={(v) => {
                setAmount(v);
                fe.clear('amount');
              }}
            />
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
          <Field label="Khoản mục" required full error={fe.errors.category}>
            <Input list="cash-categories" value={category} placeholder="Chọn hoặc gõ khoản mục" onChange={(e) => pickCategory(e.target.value)} />
            <datalist id="cash-categories">
              {CATEGORY_SUGGESTIONS[type].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <div className="span-all cash-chips-row">
            {CATEGORY_SUGGESTIONS[type].map((c) => (
              <button key={c} type="button" className={`chip${category === c ? ' chip--on' : ''}`} onClick={() => pickCategory(c)}>
                {c}
              </button>
            ))}
          </div>
          <Field label="Thời gian" error={fe.errors.occurredAt}>
            <Input
              type="datetime-local"
              value={occurredAt}
              max={localNow()}
              onChange={(e) => {
                setOccurredAt(e.target.value);
                fe.clear('occurredAt');
              }}
            />
          </Field>
          <Field label="Ghi chú">
            <Input value={note} placeholder="VD: tiền điện tháng 9" onChange={(e) => setNote(e.target.value)} />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}
