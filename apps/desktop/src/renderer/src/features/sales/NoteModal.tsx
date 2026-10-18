import { useState } from 'react';
import { Plus, Settings2, X } from 'lucide-react';
import { Button, Field, Input, Modal, Stack, useToast } from '@pos/ui';
import { useShopSettings } from '../../hooks/useShopSettings';
import { useIsOwner } from '../../hooks/useLicense';
import './sales.css';

export const NOTE_MAX = 200;
const QUICK_NOTE_MAX = 40;

const splitNote = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

/** Ô ghi chú món + nút chọn nhanh (dùng ở hộp chọn món và hộp sửa ghi chú). Ghi chú nhanh do chủ shop tự tạo ngay tại đây. */
export function NoteField({ value, onChange, autoFocus, hint }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; hint?: string }) {
  const { settings, save } = useShopSettings();
  const isOwner = useIsOwner();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const quick = settings?.quickNotes ?? [];

  const toggle = (q: string) => {
    const parts = splitNote(value);
    onChange((parts.includes(q) ? parts.filter((p) => p !== q) : [...parts, q]).join(', '));
  };

  const saveQuick = async (list: string[]) => {
    if (!settings) return;
    try {
      await save({ ...settings, quickNotes: list });
    } catch (e) {
      toast.error('Không lưu được ghi chú nhanh', e instanceof Error ? e.message : String(e));
    }
  };

  const add = () => {
    const q = draft.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!q) return;
    setDraft('');
    if (quick.some((x) => x.toLowerCase() === q.toLowerCase())) return;
    void saveQuick([...quick, q]);
  };

  return (
    <Stack gap={8}>
      <Field label="Ghi chú" hint={hint}>
        <Input autoFocus={autoFocus} value={value} maxLength={NOTE_MAX} onChange={(e) => onChange(e.target.value)} placeholder="Vd: ít đá, không hành" />
      </Field>
      {editing ? (
        <div className="note-quick-edit">
          <div className="note-chips">
            {quick.map((q) => (
              <span key={q} className="note-chip note-chip-edit">
                {q}
                <button type="button" aria-label={`Xoá ${q}`} onClick={() => void saveQuick(quick.filter((x) => x !== q))}>
                  <X size={13} />
                </button>
              </span>
            ))}
            {quick.length === 0 && <span className="note-quick-empty">Chưa có ghi chú nhanh nào.</span>}
          </div>
          <div className="note-quick-add">
            <Input
              autoFocus
              value={draft}
              maxLength={QUICK_NOTE_MAX}
              placeholder="Thêm ghi chú nhanh, vd: Ít đá"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter thêm ghi chú, không gửi hộp thoại bên ngoài
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <Button icon={Plus} onClick={add} disabled={!draft.trim()}>
              Thêm
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Xong
            </Button>
          </div>
        </div>
      ) : quick.length > 0 ? (
        <div className="note-chips">
          {quick.map((q) => (
            <button key={q} type="button" className="note-chip" aria-pressed={splitNote(value).includes(q)} onClick={() => toggle(q)}>
              {q}
            </button>
          ))}
          {isOwner && (
            <Button size="sm" variant="ghost" icon={Settings2} onClick={() => setEditing(true)}>
              Quản lý
            </Button>
          )}
        </div>
      ) : (
        <div className="note-quick-none">
          <span className="note-quick-empty">{isOwner ? 'Chưa có ghi chú nhanh.' : 'Chưa có ghi chú nhanh — nhờ chủ cửa hàng tạo.'}</span>
          {isOwner && (
            <Button size="sm" icon={Plus} onClick={() => setEditing(true)}>
              Tạo ghi chú nhanh
            </Button>
          )}
        </div>
      )}
    </Stack>
  );
}

export function NoteModal({
  productName,
  note: initial,
  hint,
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
