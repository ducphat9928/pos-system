'use client';

import { useMemo, useState, useTransition } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { dayUnits } from '@pos/shared-types';
import { Alert, Badge, Button, Card, Field, FormGrid, IconButton, Input, Modal, Select, Stack, TableWrap, useFieldErrors, useToast } from '@pos/ui';
import { deleteShift, saveShift } from '../../actions';
import { hm, viNum, type Employee, type Shift } from '../_payroll/types';

// Tự định dạng theo giờ Việt Nam (không dùng Intl): chuỗi server dựng và trình duyệt dựng lại phải giống hệt (tránh lỗi hydration)
const DOW = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const time = { format: (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(11, 16) };
const dayLabel = (day: string) => `${DOW[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** ISO → { date: YYYY-MM-DD, time: HH:mm } theo giờ Việt Nam. */
function vnParts(iso: string): { date: string; time: string } {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
}
const toIso = (date: string, t: string) => `${date}T${t}:00+07:00`;

/** Chấm công tháng: tổng hợp theo nhân viên + danh sách ca, chủ shop thêm / sửa / xoá ca. */
export function AttendanceView({ month, employees, shifts, closedIds }: { month: string; employees: Employee[]; shifts: Shift[]; closedIds: string[] }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Shift | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const [pending, start] = useTransition();

  const summary = useMemo(
    () =>
      employees
        .map((e) => {
          const mine = shifts.filter((s) => s.employeeId === e.id);
          const byDay = new Map<string, number>();
          for (const s of mine) if (s.minutes) byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.minutes);
          return {
            e,
            days: byDay.size,
            units: [...byDay.values()].reduce((a, m) => a + dayUnits(m), 0),
            minutes: [...byDay.values()].reduce((a, m) => a + m, 0),
            open: mine.filter((s) => s.minutes === null).length,
          };
        })
        .filter((r) => r.e.isActive || r.days || r.open),
    [employees, shifts],
  );

  const shown = shifts.filter((s) => !filter || s.employeeId === filter);
  const byDate = useMemo(() => {
    const m = new Map<string, Shift[]>();
    for (const s of shown) m.set(s.day, [...(m.get(s.day) ?? []), s]);
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [shown]);

  const remove = (s: Shift) =>
    start(async () => {
      if (!confirm(`Xoá ca của ${s.employeeName} ngày ${s.day}?`)) return;
      const r = await deleteShift(s.id);
      if (r.ok) toast.success('Đã xoá ca làm');
      else toast.error('Không xoá được', r.error);
    });

  return (
    <Stack gap={20}>
      <Card title="Tổng hợp tháng" description="Ngày làm từ 4 giờ trở lên = 1 công, ít hơn = nửa công">
        {summary.length === 0 ? (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Chưa có nhân viên — thêm ở mục Nhân viên.
          </p>
        ) : (
          <TableWrap>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Nhân viên</th>
                  <th className="num">Ngày làm</th>
                  <th className="num">Công</th>
                  <th className="num">Giờ làm</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr key={r.e.id}>
                    <td>
                      <b>{r.e.name}</b>
                      <div className="cell-sub">{r.e.position ?? '—'}</div>
                    </td>
                    <td className="num">{r.days}</td>
                    <td className="num">
                      <b>{viNum(r.units)}</b>
                    </td>
                    <td className="num">{hm(r.minutes)}</td>
                    <td>
                      {r.open > 0 && <Badge tone="warning">{r.open} ca chưa ra ca</Badge>}
                      {closedIds.includes(r.e.id) && <Badge tone="neutral">Đã chốt lương</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Card
        title={`Ca làm · ${shown.length}`}
        actions={
          <div className="row" style={{ gap: 8 }}>
            <div style={{ width: 200 }}>
              <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Lọc nhân viên">
                <option value="">Mọi nhân viên</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button size="sm" variant="primary" icon={Plus} disabled={!employees.some((e) => e.isActive)} onClick={() => setEditing('new')}>
              Thêm công
            </Button>
          </div>
        }
      >
        {byDate.length === 0 ? (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Chưa có ca làm trong tháng. Nhân viên chấm công bằng PIN ở trang <b>Chấm công</b> trên máy bán hàng, hoặc bấm “Thêm công”.
          </p>
        ) : (
          <TableWrap>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Nhân viên</th>
                  <th>Vào ca</th>
                  <th>Ra ca</th>
                  <th className="num">Thời gian</th>
                  <th>Nguồn</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {byDate.flatMap(([day, list]) =>
                  list.map((s, i) => {
                    const locked = closedIds.includes(s.employeeId);
                    return (
                      <tr key={s.id}>
                        <td className="nowrap">{i === 0 ? <b>{dayLabel(day)}</b> : ''}</td>
                        <td>{s.employeeName}</td>
                        <td>{time.format(new Date(s.checkIn))}</td>
                        <td>{s.checkOut ? time.format(new Date(s.checkOut)) : <Badge tone="warning">Đang trong ca</Badge>}</td>
                        <td className="num">{s.minutes !== null ? hm(s.minutes) : '—'}</td>
                        <td className="cell-sub">
                          {s.source === 'pos' ? `Máy bán hàng${s.deviceName ? ` · ${s.deviceName}` : ''}` : 'Chủ shop nhập'}
                          {s.note && <div>{s.note}</div>}
                        </td>
                        <td className="nowrap" style={{ textAlign: 'right' }}>
                          {!locked && (
                            <>
                              <IconButton icon={Pencil} label="Sửa ca" size="sm" variant="ghost" onClick={() => setEditing(s)} />
                              <IconButton icon={Trash2} label="Xoá ca" size="sm" variant="ghost" disabled={pending} onClick={() => remove(s)} />
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      {editing && <ShiftModal month={month} shift={editing === 'new' ? null : editing} employees={employees} onClose={() => setEditing(null)} />}
    </Stack>
  );
}

function ShiftModal({ month, shift, employees, onClose }: { month: string; shift: Shift | null; employees: Employee[]; onClose: () => void }) {
  const toast = useToast();
  const inP = shift ? vnParts(shift.checkIn) : null;
  const outP = shift?.checkOut ? vnParts(shift.checkOut) : null;
  const today = vnParts(new Date().toISOString()).date;
  const [employeeId, setEmployeeId] = useState(shift?.employeeId ?? employees.find((e) => e.isActive)?.id ?? '');
  const [date, setDate] = useState(inP?.date ?? (today.startsWith(month) ? today : `${month}-01`));
  const [from, setFrom] = useState(inP?.time ?? '08:00');
  const [to, setTo] = useState(outP?.time ?? (shift ? '' : '17:00'));
  const [note, setNote] = useState(shift?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'employeeId' | 'date' | 'from' | 'to' | 'note'>();
  const [pending, start] = useTransition();
  // Ra ca sớm hơn giờ vào = qua đêm (ca tối kết thúc hôm sau)
  const outDate = to && to <= from ? new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : date;

  const submit = () =>
    start(async () => {
      setError(null);
      const ok = fe.check({
        employeeId: !employeeId && 'Chọn nhân viên',
        date: !date && 'Chọn ngày làm',
        from: !from && 'Nhập giờ vào ca',
      });
      if (!ok) return;
      const r = await saveShift(shift?.id ?? null, { employeeId, checkIn: toIso(date, from), checkOut: to ? toIso(outDate, to) : null, note: note.trim() || null });
      if (!r.ok) {
        const f = r.fields ?? {};
        fe.setErrors({ employeeId: f['employeeId'], from: f['checkIn'], to: f['checkOut'], note: f['note'] });
        return setError(r.error);
      }
      toast.success(shift ? 'Đã sửa ca làm' : 'Đã thêm công');
      onClose();
    });

  return (
    <Modal
      title={shift ? 'Sửa ca làm' : 'Thêm công'}
      size="md"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <Button type="submit" variant="primary" block loading={pending}>
          Lưu
        </Button>
      }
    >
      <Stack gap={14}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Nhân viên" full required error={fe.errors.employeeId}>
            <Select
              value={employeeId}
              onChange={(e) => {
                setEmployeeId(e.target.value);
                fe.clear('employeeId');
              }}
              disabled={!!shift}
            >
              {employees
                .filter((e) => e.isActive || e.id === shift?.employeeId)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                    {e.position ? ` · ${e.position}` : ''}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Ngày làm" required error={fe.errors.date}>
            <Input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                fe.clear('date');
              }}
            />
          </Field>
          <span />
          <Field label="Giờ vào ca" required error={fe.errors.from}>
            <Input
              type="time"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                fe.clear('from');
              }}
            />
          </Field>
          <Field label="Giờ ra ca" error={fe.errors.to} hint={to && to <= from ? 'Ra ca hôm sau (ca qua đêm)' : 'Để trống nếu đang trong ca'}>
            <Input
              type="time"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                fe.clear('to');
              }}
            />
          </Field>
          <Field label="Ghi chú" full error={fe.errors.note}>
            <Input
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                fe.clear('note');
              }}
              placeholder="Quên chấm công, làm thêm giờ…"
            />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}
