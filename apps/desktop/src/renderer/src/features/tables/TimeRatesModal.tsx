import { useEffect, useState } from 'react';
import { Pencil, Plus, Timer, Trash2, X } from 'lucide-react';
import { formatMinutes, timeRateError, WEEKDAY_LABEL, type TimeRate, type TimeWindow } from '@pos/shared-types';
import type { TimeRateInput } from '@shared/ipc';
import { useShopType } from '../../hooks/useLicense';
import { Alert, Badge, Button, Checkbox, EmptyState, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Row, Select, Stack, formatVnd, useToast } from '@pos/ui';

interface Props {
  onChanged: () => void;
  onClose: () => void;
}

const BLOCKS = [1, 5, 10, 15, 30, 60];
const EMPTY: TimeRateInput = { name: '', pricePerHour: 0, blockMinutes: 1, minMinutes: 0, windows: [], isActive: true };

/** "T2–T6 18:00–24:00: 150.000 ₫/giờ" */
function windowText(w: TimeWindow): string {
  const days = w.days.length === 0 || w.days.length === 7 ? 'Mọi ngày' : w.days.map((d) => WEEKDAY_LABEL[d]).join(', ');
  return `${days} ${w.from}–${w.to}: ${formatVnd(w.pricePerHour)} ₫/giờ`;
}

/** Bảng giá giờ (karaoke, bida, phòng game…): giá thường, làm tròn, tính tối thiểu, giá riêng theo khung giờ. */
export function TimeRatesModal({ onChanged, onClose }: Props) {
  const toast = useToast();
  const seat = useShopType().seatLabel.toLowerCase();
  const [rates, setRates] = useState<TimeRate[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: TimeRateInput } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => void window.pos.tables.rates().then(setRates);
  useEffect(load, []);

  const save = async () => {
    if (!editing) return;
    const err = timeRateError(editing.form);
    if (err) return setError(err);
    setBusy(true);
    try {
      await window.pos.tables.saveRate(editing.id, editing.form);
      toast.success(editing.id ? 'Đã lưu bảng giá' : 'Đã thêm bảng giá', editing.id ? undefined : `Gắn bảng giá cho ${seat} ở Quản lý ${seat}.`);
      setEditing(null);
      load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: TimeRate) => {
    if (!confirm(`Xoá bảng giá "${r.name}"? Các phòng đang gắn sẽ thôi tính giờ.`)) return;
    try {
      await window.pos.tables.removeRate(r.id);
      load();
      onChanged();
    } catch (e) {
      toast.error('Không xoá được', (e as Error).message);
    }
  };

  if (editing) {
    const f = editing.form;
    const set = (patch: Partial<TimeRateInput>) => {
      setEditing({ ...editing, form: { ...f, ...patch } });
      setError(null);
    };
    const setWindow = (i: number, patch: Partial<TimeWindow>) => set({ windows: f.windows.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
    return (
      <Modal
        title={editing.id ? 'Sửa bảng giá giờ' : 'Thêm bảng giá giờ'}
        size="md"
        dismissable={false}
        onClose={() => setEditing(null)}
        onSubmit={() => void save()}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Quay lại
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Lưu
            </Button>
          </>
        }
      >
        <Stack gap={14}>
          {error && <Alert>{error}</Alert>}
          <FormGrid>
            <Field label="Tên bảng giá" required>
              <Input autoFocus value={f.name} maxLength={60} placeholder="Vd: Phòng thường, Phòng VIP, Bàn bida" onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Giá mỗi giờ" required>
              <MoneyInput value={f.pricePerHour} onChange={(v) => set({ pricePerHour: v })} />
            </Field>
            <Field label="Làm tròn lên theo" hint="Vd 15 phút: hát 1 giờ 05 tính 1 giờ 15">
              <Select value={f.blockMinutes} onChange={(e) => set({ blockMinutes: Number(e.target.value) })}>
                {BLOCKS.map((b) => (
                  <option key={b} value={b}>
                    {b === 1 ? 'Từng phút' : `${b} phút`}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tính tối thiểu (phút)" hint="0 = không; vd karaoke tính tối thiểu 60 phút">
              <NumberInput min={0} max={1440} value={f.minMinutes} onChange={(v) => set({ minMinutes: v })} />
            </Field>
          </FormGrid>

          <div>
            <Row gap={8} style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <b>Giá riêng theo khung giờ</b>
              <Button
                size="sm"
                icon={Plus}
                onClick={() => set({ windows: [...f.windows, { days: [], from: '18:00', to: '24:00', pricePerHour: f.pricePerHour }] })}
              >
                Thêm khung giờ
              </Button>
            </Row>
            {f.windows.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                Chưa có — mọi lúc tính {formatVnd(f.pricePerHour)} ₫/giờ. Thêm khung để tính giá tối / cuối tuần khác.
              </p>
            ) : (
              <Stack gap={10}>
                {f.windows.map((w, i) => (
                  <div key={i} className="rate-window">
                    <Row gap={6} style={{ flexWrap: 'wrap' }}>
                      {WEEKDAY_LABEL.map((label, d) => (
                        <Checkbox
                          key={d}
                          label={label}
                          checked={w.days.includes(d)}
                          onChange={(on) => setWindow(i, { days: on ? [...w.days, d].sort() : w.days.filter((x) => x !== d) })}
                        />
                      ))}
                      <span className="muted" style={{ fontSize: 12 }}>
                        (không chọn = mọi ngày)
                      </span>
                    </Row>
                    <Row gap={8}>
                      <Input size="sm" value={w.from} maxLength={5} placeholder="18:00" onChange={(e) => setWindow(i, { from: e.target.value })} aria-label="Từ giờ" />
                      <span>→</span>
                      <Input size="sm" value={w.to} maxLength={5} placeholder="24:00" onChange={(e) => setWindow(i, { to: e.target.value })} aria-label="Đến giờ" />
                      <MoneyInput size="sm" value={w.pricePerHour} onChange={(v) => setWindow(i, { pricePerHour: v })} aria-label="Giá mỗi giờ" />
                      <span className="muted">₫/giờ</span>
                      <IconButton size="sm" variant="danger-ghost" icon={X} label="Bỏ khung" onClick={() => set({ windows: f.windows.filter((_, j) => j !== i) })} />
                    </Row>
                  </div>
                ))}
                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  Khung qua nửa đêm ghi kiểu 22:00 → 02:00. Hai khung trùng nhau thì khung ở trên được dùng.
                </p>
              </Stack>
            )}
          </div>
          <Checkbox label="Đang dùng (bỏ chọn để tạm ngừng — phòng gắn bảng giá này không bắt đầu giờ được)" checked={f.isActive} onChange={(v) => set({ isActive: v })} />
        </Stack>
      </Modal>
    );
  }

  return (
    <Modal
      title="Giá theo giờ"
      subtitle={`Karaoke, bida, phòng game… — gắn bảng giá cho từng ${seat} ở Quản lý ${seat}`}
      size="md"
      onClose={onClose}
      footer={
        <Button variant="primary" icon={Plus} onClick={() => setEditing({ id: null, form: EMPTY })}>
          Thêm bảng giá
        </Button>
      }
    >
      {rates && rates.length === 0 ? (
        <EmptyState icon={Timer} title="Chưa có bảng giá giờ" description="Vd: Phòng thường 120.000 ₫/giờ, tối 18:00–24:00 giá 150.000 ₫." />
      ) : (
        <ul className="rate-list">
          {(rates ?? []).map((r) => (
            <li key={r.id}>
              <div>
                <b>{r.name}</b> · {formatVnd(r.pricePerHour)} ₫/giờ {!r.isActive && <Badge tone="neutral">Tạm ngừng</Badge>}
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {[
                    r.blockMinutes > 1 && `làm tròn ${r.blockMinutes} phút`,
                    r.minMinutes > 0 && `tối thiểu ${formatMinutes(r.minMinutes)}`,
                    ...r.windows.map(windowText),
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Tính từng phút'}
                </div>
              </div>
              <Row gap={4}>
                <IconButton
                  size="sm"
                  variant="ghost"
                  icon={Pencil}
                  label="Sửa"
                  onClick={() =>
                    setEditing({
                      id: r.id,
                      form: { name: r.name, pricePerHour: r.pricePerHour, blockMinutes: r.blockMinutes, minMinutes: r.minMinutes, windows: r.windows, isActive: r.isActive },
                    })
                  }
                />
                <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá" onClick={() => void remove(r)} />
              </Row>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
