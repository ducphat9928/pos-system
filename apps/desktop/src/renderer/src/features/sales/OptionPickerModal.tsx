import { useState } from 'react';
import {
  defaultSelection,
  optionsTotal,
  selectionError,
  selectionToOptions,
  type ID,
  type OptionGroup,
  type OrderItemOption,
} from '@pos/shared-types';
import { Alert, Badge, Button, Modal, Stack, cx, formatVnd } from '@pos/ui';
import { useShopWords } from '../../hooks/useLicense';
import { NoteField } from './NoteModal';
import './sales.css';

interface Props {
  productName: string;
  /** Giá món chưa gồm tuỳ chọn. */
  basePrice: number;
  groups: OptionGroup[];
  /** Tuỳ chọn đang có (sửa dòng đã thêm); bỏ trống = chọn sẵn mặc định. */
  current?: OrderItemOption[];
  /** Ghi chú đang có (sửa dòng đã thêm). */
  currentNote?: string | null;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: (options: OrderItemOption[], note: string | null) => void;
}

/** Tuỳ chọn đã chụp trên dòng → lựa chọn theo nhóm hiện tại (khớp theo tên nhóm + tên tuỳ chọn). */
function selectionFrom(groups: OptionGroup[], options: OrderItemOption[]): Record<ID, string[]> {
  const out: Record<ID, string[]> = {};
  for (const g of groups) out[g.id] = g.options.filter((o) => options.some((x) => x.group === g.name && x.name === o.name)).map((o) => o.id);
  return out;
}

/** Chọn size / topping / mức đường… khi thêm món. Nhóm chọn một bấm là đổi; nhóm chọn nhiều bấm để bật / tắt. */
export function OptionPickerModal({ productName, basePrice, groups, current, currentNote, confirmLabel = 'Thêm vào đơn', onClose, onConfirm }: Props) {
  const { item } = useShopWords();
  const [note, setNote] = useState(currentNote ?? '');
  const [selected, setSelected] = useState<Record<ID, string[]>>(() => (current ? selectionFrom(groups, current) : defaultSelection(groups)));
  const [error, setError] = useState<string | null>(null);

  const toggle = (g: OptionGroup, optionId: string) => {
    const cur = selected[g.id] ?? [];
    let next: string[];
    if (!g.multiple) next = cur.includes(optionId) && !g.required ? [] : [optionId];
    else if (cur.includes(optionId)) next = cur.filter((x) => x !== optionId);
    else if (g.maxSelect > 0 && cur.length >= g.maxSelect) return setError(`${g.name}: tối đa ${g.maxSelect} lựa chọn`);
    else next = [...cur, optionId];
    setSelected({ ...selected, [g.id]: next });
    setError(null);
  };

  const options = selectionToOptions(groups, selected);
  const total = basePrice + optionsTotal(options);

  const submit = () => {
    const err = selectionError(groups, selected);
    if (err) return setError(err);
    onConfirm(options, note.trim() || null);
  };

  return (
    <Modal
      title={productName}
      subtitle={`Giá ${item} ${formatVnd(basePrice)} ₫`}
      size="md"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button variant="primary" type="submit" autoFocus>
            {confirmLabel} · {formatVnd(total)} ₫
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        {groups.map((g) => {
          const cur = selected[g.id] ?? [];
          return (
            <div key={g.id} className="option-group">
              <div className="option-group__head">
                <b>{g.name}</b>
                {g.required ? <Badge tone="warning">Bắt buộc</Badge> : <span className="muted">Không bắt buộc</span>}
                <span className="muted">
                  {g.multiple ? (g.maxSelect > 0 ? `chọn tối đa ${g.maxSelect}` : 'chọn nhiều') : 'chọn một'}
                </span>
              </div>
              <div className="option-chips">
                {g.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={cx('option-chip', !g.multiple && 'option-chip--radio')}
                    aria-pressed={cur.includes(o.id)}
                    onClick={() => toggle(g, o.id)}
                  >
                    <span>{o.name}</span>
                    {o.price > 0 && <span className="option-chip__price">+{formatVnd(o.price)}</span>}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <NoteField value={note} onChange={setNote} />
      </Stack>
    </Modal>
  );
}
