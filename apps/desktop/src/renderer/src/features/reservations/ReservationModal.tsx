import { useEffect, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { phoneError } from '@pos/shared-types';
import type { ReservationInput, ReservationView, TableView } from '@shared/ipc';
import { Alert, Button, Field, FormGrid, Input, Modal, MoneyInput, NumberInput, PhoneInput, Segmented, Select, Stack, Textarea, useFieldErrors } from '@pos/ui';
import { useShopType } from '../../hooks/useLicense';

interface Props {
  /** null = đặt mới. */
  editing: ReservationView | null;
  /** Ngày đang xem (YYYY-MM-DD) — mặc định cho lịch mới. */
  day: string;
  /** Tên nhân viên đã dùng gần đây (gợi ý). */
  staffNames: string[];
  onClose: () => void;
  onSaved: (r: ReservationView) => void;
}

const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Mốc 15 phút kế tiếp tính từ bây giờ (lịch mới trong hôm nay). */
function nextSlot(): string {
  const d = new Date(Date.now() + 15 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return localTime(d);
}

const durationLabel = (m: number) => (m < 60 ? `${m} phút` : m % 60 ? `${Math.floor(m / 60)} giờ ${m % 60} phút` : `${m / 60} giờ`);

/** Đặt / sửa lịch: khách, giờ, bàn / phòng / ghế, nhân viên làm, tiền cọc. */
export function ReservationModal({ editing, day, staffNames, onClose, onSaved }: Props) {
  const { seatLabel: seat, bookingExample } = useShopType();
  const [tables, setTables] = useState<TableView[]>([]);
  useEffect(() => void window.pos.tables.list().then(setTables), []);

  const start = editing ? new Date(editing.startAt) : null;
  const [form, setForm] = useState({
    customerName: editing?.customerName ?? '',
    phone: editing?.phone ?? '',
    date: start ? localDay(start) : day,
    time: start ? localTime(start) : day === localDay(new Date()) ? nextSlot() : '19:00',
    durationMinutes: editing?.durationMinutes ?? 60,
    partySize: editing?.partySize ?? 1,
    tableId: editing?.tableId ?? '',
    staffName: editing?.staffName ?? '',
    service: editing?.service ?? '',
    deposit: editing?.deposit ?? 0,
    depositMethod: (editing?.depositMethod ?? 'cash') as 'cash' | 'bank',
    note: editing?.note ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'customerName' | 'phone' | 'date'>();
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    fe.clear(...(Object.keys(patch) as ('customerName' | 'phone' | 'date')[]));
    setError(null);
  };
  const durations = DURATIONS.includes(form.durationMinutes) ? DURATIONS : [...DURATIONS, form.durationMinutes].sort((a, b) => a - b);
  const times = TIMES.includes(form.time) ? TIMES : [...TIMES, form.time].sort();

  const save = async () => {
    const ok = fe.check({
      customerName: !form.customerName.trim() && 'Nhập tên khách',
      phone: phoneError(form.phone),
      date: !/^\d{4}-\d{2}-\d{2}$/.test(form.date) && 'Chọn ngày',
    });
    if (!ok) return;
    const [y, mo, d] = form.date.split('-').map(Number) as [number, number, number];
    const [h, mi] = form.time.split(':').map(Number) as [number, number];
    const input: ReservationInput = {
      customerName: form.customerName,
      phone: form.phone || null,
      tableId: form.tableId || null,
      staffName: form.staffName || null,
      service: form.service || null,
      startAt: new Date(y, mo - 1, d, h, mi).toISOString(),
      durationMinutes: form.durationMinutes,
      partySize: form.partySize,
      deposit: form.deposit,
      depositMethod: form.deposit > 0 ? form.depositMethod : null,
      note: form.note || null,
    };
    setSaving(true);
    try {
      onSaved(await window.pos.reservations.save(editing?.id ?? null, input));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? 'Sửa lịch đặt' : 'Đặt chỗ / lịch hẹn'}
      size="md"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={CalendarPlus} loading={saving}>
            {editing ? 'Lưu' : 'Đặt lịch'}
          </Button>
        </>
      }
    >
      <Stack gap={14}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Tên khách" required error={fe.errors.customerName}>
            <Input autoFocus maxLength={80} value={form.customerName} placeholder="Vd: Anh Nam" onChange={(e) => set({ customerName: e.target.value })} />
          </Field>
          <Field label="Số điện thoại" error={fe.errors.phone} hint="Có SĐT thì lưu khách để lần sau tìm lại">
            <PhoneInput value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Ngày" required error={fe.errors.date}>
            <Input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Giờ">
            <Select value={form.time} onChange={(e) => set({ time: e.target.value })}>
              {times.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Thời lượng">
            <Select value={form.durationMinutes} onChange={(e) => set({ durationMinutes: Number(e.target.value) })}>
              {durations.map((m) => (
                <option key={m} value={m}>
                  {durationLabel(m)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Số người">
            <NumberInput min={1} max={500} value={form.partySize} onChange={(v) => set({ partySize: v })} />
          </Field>
          <Field label={`${seat} giữ cho khách`} hint="Trùng giờ với lịch khác cùng chỗ sẽ báo">
            <Select value={form.tableId} onChange={(e) => set({ tableId: e.target.value })}>
              <option value="">Chưa xếp</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.area ? `${t.area} · ${t.name}` : t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nhân viên làm" hint="Nail / spa / tóc — trùng giờ cùng người sẽ báo">
            <Input list="resv-staff" maxLength={60} value={form.staffName} placeholder="Không bắt buộc" onChange={(e) => set({ staffName: e.target.value })} />
            <datalist id="resv-staff">
              {staffNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
          <Field label="Dịch vụ / dịp" full>
            <Input maxLength={120} value={form.service} placeholder={`Vd: ${bookingExample}`} onChange={(e) => set({ service: e.target.value })} />
          </Field>
          <Field label="Tiền cọc" hint={editing?.deposit ? 'Đã ghi phiếu thu — không đổi được' : 'Ghi phiếu thu ở Thu chi'}>
            <MoneyInput value={form.deposit} disabled={!!editing} onChange={(v) => set({ deposit: v })} />
          </Field>
          {form.deposit > 0 && (
            <Field label="Nhận cọc bằng">
              <Segmented
                value={form.depositMethod}
                onChange={(m) => !editing && set({ depositMethod: m })}
                items={[
                  { id: 'cash', label: 'Tiền mặt' },
                  { id: 'bank', label: 'Chuyển khoản' },
                ]}
              />
            </Field>
          )}
          <Field label="Ghi chú" full>
            <Textarea rows={2} maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}
