import { useState } from 'react';
import type { OrderItemDetail } from '@shared/ipc';
import { Button, Field, Input, Modal, Stack } from '@pos/ui';

/** Ghi chú hay dùng — bấm để thêm nhanh. */
const QUICK = ['Ít đá', 'Không đá', 'Ít đường', 'Không đường', 'Ít cay', 'Không hành', 'Mang về'];

export function NoteModal({ item, onClose, onSave }: { item: OrderItemDetail; onClose: () => void; onSave: (note: string | null) => void }) {
  const [note, setNote] = useState(item.note ?? '');
  const toggle = (q: string) => {
    const parts = note.split(',').map((s) => s.trim()).filter(Boolean);
    setNote((parts.includes(q) ? parts.filter((p) => p !== q) : [...parts, q]).join(', '));
  };
  return (
    <Modal
      title={`Ghi chú · ${item.productName}`}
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
      <Stack gap={12}>
        <Field label="Ghi chú cho bếp" hint="In trên phiếu bếp">
          <Input autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Vd: ít đá, không hành" />
        </Field>
        <div className="note-chips">
          {QUICK.map((q) => (
            <button key={q} type="button" className="note-chip" aria-pressed={note.includes(q)} onClick={() => toggle(q)}>
              {q}
            </button>
          ))}
        </div>
      </Stack>
    </Modal>
  );
}
