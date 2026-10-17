import { useState } from 'react';
import { Button, Field, Input, Modal, Stack } from '@pos/ui';

/** Ghi chú hay dùng — bấm để thêm nhanh. */
const QUICK = ['Ít đá', 'Không đá', 'Ít đường', 'Không đường', 'Ít cay', 'Không hành', 'Mang về'];

export const NOTE_MAX = 200;

/** Ô ghi chú món + nút chọn nhanh (dùng ở hộp chọn món và hộp sửa ghi chú). */
export function NoteField({ value, onChange, autoFocus, hint }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; hint?: string }) {
  const toggle = (q: string) => {
    const parts = value.split(',').map((s) => s.trim()).filter(Boolean);
    onChange((parts.includes(q) ? parts.filter((p) => p !== q) : [...parts, q]).join(', '));
  };
  return (
    <Stack gap={8}>
      <Field label="Ghi chú" hint={hint}>
        <Input autoFocus={autoFocus} value={value} maxLength={NOTE_MAX} onChange={(e) => onChange(e.target.value)} placeholder="Vd: ít đá, không hành" />
      </Field>
      <div className="note-chips">
        {QUICK.map((q) => (
          <button key={q} type="button" className="note-chip" aria-pressed={value.split(',').map((s) => s.trim()).includes(q)} onClick={() => toggle(q)}>
            {q}
          </button>
        ))}
      </div>
    </Stack>
  );
}

export function NoteModal({
  productName,
  note: initial,
  hint = 'In trên phiếu bếp',
  onClose,
  onSave,
}: {
  productName: string;
  note: string | null;
  hint?: string;
  onClose: () => void;
  onSave: (note: string | null) => void;
}) {
  const [note, setNote] = useState(initial ?? '');
  return (
    <Modal
      title={`Ghi chú · ${productName}`}
      size="sm"
      onClose={onClose}
      onSubmit={() => onSave(note.trim() || null)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button variant="primary" type="submit">
            Lưu ghi chú
          </Button>
        </>
      }
    >
      <NoteField value={note} onChange={setNote} autoFocus hint={hint} />
    </Modal>
  );
}
