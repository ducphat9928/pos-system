'use client';

import { useMemo, useState, useTransition } from 'react';
import { Check, Clock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { dayUnits, LATE_STATUS_LABEL, SHIFT_KIND_LABEL, WEEKDAY_LABEL, weekdayOf, type LateStatus, type ShiftKind } from '@pos/shared-types';
import { Alert, Badge, Button, Card, Checkbox, Field, FormGrid, IconButton, Input, Modal, Row, Select, Stack, TableWrap, type Tone, useFieldErrors, useToast } from '@pos/ui';
import { deleteShift, reviewLate, savePayrollSettings, saveShift } from '../../actions';
import { hm, viNum, type Employee, type PayrollSettings, type Shift } from '../_payroll/types';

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
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const LATE_TONE: Record<LateStatus, Tone> = { excused: 'neutral', pending: 'warning', approved: 'success', rejected: 'danger' };

/** 'T2, T3, T4, T5, T6, T7' — cả tuần thì 'Cả tuần'. */
const workDaysLabel = (days: number[]) => (days.length === 7 ? 'cả tuần' : [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => WEEKDAY_LABEL[d]).join(', '));

/**
 * Số ngày vắng: ngày làm cố định trong tháng (từ ngày vào làm tới hôm qua) không có ca thường nào.
 * Chỉ tính khi shop đã đặt giờ làm.
 */
function absentDays(month: string, settings: PayrollSettings, e: Employee, workedDays: Set<string>, today: string): number {
  if (!settings.hours) return 0;
  let n = 0;
  const from = e.startDate && e.startDate > `${month}-01` ? e.startDate : `${month}-01`;
  for (let d = from; d.startsWith(month) && d < today; d = addDays(d, 1)) {
    if (settings.workDays.includes(weekdayOf(d)) && !workedDays.has(d)) n++;
  }
  return n;
}

/** Chấm công tháng: giờ làm của shop, tổng hợp theo nhân viên + danh sách ca, chủ shop thêm / sửa / xoá ca. */
export function AttendanceView({
  month,
  settings,
  employees,
  shifts,
  closedIds,
}: {
  month: string;
  settings: PayrollSettings;
  employees: Employee[];
  shifts: Shift[];
  closedIds: string[];
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<Shift | ShiftKind | null>(null);
  const [editHours, setEditHours] = useState(false);
  const [filter, setFilter] = useState('');
  const [pending, start] = useTransition();

  const summary = useMemo(() => {
    const today = vnParts(new Date().toISOString()).date;
    return employees
      .map((e) => {
        const mine = shifts.filter((s) => s.employeeId === e.id);
        const byDay = new Map<string, number>();
        let ot = 0;
        for (const s of mine) {
          if (!s.minutes) continue;
          if (s.countedAs === 'overtime') ot += s.minutes;
          else byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.minutes);
        }
        const worked = new Set(mine.filter((s) => s.countedAs === 'regular').map((s) => s.day));
        return {
          e,
          days: byDay.size,
          units: [...byDay.values()].reduce((a, m) => a + dayUnits(m), 0),
          minutes: [...byDay.values()].reduce((a, m) => a + m, 0),
          ot,
          open: mine.filter((s) => s.minutes === null).length,
          late: mine.filter((s) => s.lateStatus && s.lateStatus !== 'excused').length,
          absent: e.isActive ? absentDays(month, settings, e, worked, today) : 0,
        };
      })
      .filter((r) => r.e.isActive || r.days || r.ot || r.open);
  }, [employees, shifts, month, settings]);

  // Đi trễ chờ duyệt (cả tháng, mọi nhân viên)
  const lateQueue = shifts.filter((s) => s.lateStatus === 'pending').sort((a, b) => a.checkIn.localeCompare(b.checkIn));

  const review = (s: Shift, approve: boolean) =>
    start(async () => {
      const r = await reviewLate(s.id, approve);
      if (r.ok) toast.success(approve ? `Đã duyệt đi trễ — ${s.employeeName} được tính đủ công` : `Không duyệt — ${s.employeeName} tính công từ giờ vào thực tế`);
      else toast.error('Không lưu được', r.error);
    });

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
      <Card
        title={settings.hours ? `Giờ làm của shop · ${settings.hours.start} – ${settings.hours.end}` : 'Giờ làm của shop'}
        actions={
          <Button size="sm" icon={Clock} onClick={() => setEditHours(true)}>
            {settings.hours ? 'Sửa giờ làm' : 'Đặt giờ làm'}
          </Button>
        }
      >
        <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
          {settings.hours
            ? `Làm ${workDaysLabel(settings.workDays)}. Ca thường chỉ tính công trong khung giờ này${settings.hours.end <= settings.hours.start ? ' (qua đêm)' : ''} — đến sớm / về muộn không tính; làm ngày nghỉ tự tính tăng ca. Vào trễ quá ${settings.lateGraceMinutes} phút phải ghi lý do chờ duyệt. Làm thêm giờ → bấm “Thêm tăng ca”, trả ${settings.otPercent}% lương giờ thường.`
            : 'Chưa đặt — ca thường đang tính đủ thời gian vào → ra. Đặt giờ mở / đóng cửa và ngày làm trong tuần để chỉ tính công trong giờ làm, theo dõi đi trễ.'}
        </p>
      </Card>

      {lateQueue.length > 0 && (
        <Card title={`Đi trễ chờ duyệt · ${lateQueue.length}`} description="Duyệt: tính đủ công như đúng giờ. Không duyệt: tính từ giờ vào ca thực tế.">
          <TableWrap>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Nhân viên</th>
                  <th>Vào ca</th>
                  <th>Lý do</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lateQueue.map((s) => {
                  const locked = closedIds.includes(s.employeeId);
                  return (
                    <tr key={s.id}>
                      <td className="nowrap">{dayLabel(s.day)}</td>
                      <td>{s.employeeName}</td>
                      <td className="nowrap">
                        {time.format(new Date(s.checkIn))} · <b>trễ {s.lateMinutes} phút</b>
                      </td>
                      <td>{s.lateReason ?? '—'}</td>
                      <td className="nowrap" style={{ textAlign: 'right' }}>
                        {locked ? (
                          <Badge tone="neutral">Đã chốt lương</Badge>
                        ) : (
                          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                            <Button size="sm" icon={X} disabled={pending} onClick={() => review(s, false)}>
                              Không duyệt
                            </Button>
                            <Button size="sm" variant="primary" icon={Check} disabled={pending} onClick={() => review(s, true)}>
                              Duyệt
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      )}

      <Card title="Tổng hợp tháng" description="Ngày làm từ 4 giờ trở lên = 1 công, ít hơn = nửa công; tăng ca tính riêng theo giờ">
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
                  <th className="num">Tăng ca</th>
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
                    <td className="num">{r.ot ? hm(r.ot) : '—'}</td>
                    <td>
                      {r.absent > 0 && <Badge tone="danger">Vắng {r.absent} ngày</Badge>}
                      {r.late > 0 && <Badge tone="warning">Trễ {r.late} lần</Badge>}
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
            <Button size="sm" icon={Plus} disabled={!employees.some((e) => e.isActive)} onClick={() => setEditing('overtime')}>
              Thêm tăng ca
            </Button>
            <Button size="sm" variant="primary" icon={Plus} disabled={!employees.some((e) => e.isActive)} onClick={() => setEditing('regular')}>
              Thêm công
            </Button>
          </div>
        }
      >
        {byDate.length === 0 ? (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Chưa có ca làm trong tháng. Nhân viên chấm công bằng PIN ở trang <b>Chấm công</b> trên máy bán hàng, hoặc bấm “Thêm công” (bù công quên chấm) / “Thêm tăng ca”.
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
                        <td>
                          {s.employeeName}
                          {s.countedAs === 'overtime' && (
                            <>
                              {' '}
                              <Badge tone="primary">{s.offDay && s.kind === 'regular' ? 'Ngày nghỉ · tăng ca' : 'Tăng ca'}</Badge>
                            </>
                          )}
                        </td>
                        <td>
                          {time.format(new Date(s.checkIn))}
                          {s.lateStatus && (
                            <div className="cell-sub">
                              <Badge tone={LATE_TONE[s.lateStatus]}>{`Trễ ${s.lateMinutes}p · ${LATE_STATUS_LABEL[s.lateStatus]}`}</Badge>
                              {s.lateReason && <div>{s.lateReason}</div>}
                              {!locked && s.lateStatus !== 'excused' && s.lateStatus !== 'pending' && (
                                <Button size="sm" variant="ghost" disabled={pending} onClick={() => review(s, s.lateStatus !== 'approved')}>
                                  {s.lateStatus === 'approved' ? 'Đổi: không duyệt' : 'Đổi: duyệt'}
                                </Button>
                              )}
                            </div>
                          )}
                        </td>
                        <td>{s.checkOut ? time.format(new Date(s.checkOut)) : <Badge tone="warning">Đang trong ca</Badge>}</td>
                        <td className="num">
                          {s.minutes !== null ? hm(s.minutes) : '—'}
                          {s.actualMinutes !== null && s.actualMinutes !== s.minutes && <div className="cell-sub">Thực tế {hm(s.actualMinutes)}</div>}
                        </td>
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
      {editing && (
        <ShiftModal
          month={month}
          shift={typeof editing === 'string' ? null : editing}
          kind={typeof editing === 'string' ? editing : editing.kind}
          settings={settings}
          employees={employees}
          onClose={() => setEditing(null)}
        />
      )}
      {editHours && <WorkHoursModal settings={settings} onClose={() => setEditHours(false)} />}
    </Stack>
  );
}

function WorkHoursModal({ settings, onClose }: { settings: PayrollSettings; onClose: () => void }) {
  const toast = useToast();
  const [on, setOn] = useState(true);
  const [start, setStart] = useState(settings.hours?.start ?? '08:00');
  const [end, setEnd] = useState(settings.hours?.end ?? '17:00');
  const [workDays, setWorkDays] = useState(settings.workDays);
  const [grace, setGrace] = useState(String(settings.lateGraceMinutes));
  const [otPercent, setOtPercent] = useState(String(settings.otPercent));
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'start' | 'end' | 'workDays' | 'grace' | 'otPercent'>();
  const [pending, startTx] = useTransition();

  const submit = () =>
    startTx(async () => {
      setError(null);
      const pct = Number(otPercent);
      const graceMin = Number(grace);
      const ok = fe.check({
        workDays: workDays.length === 0 && 'Chọn ít nhất 1 ngày làm',
        grace: (grace === '' || !Number.isInteger(graceMin) || graceMin < 0 || graceMin > 120) && 'Từ 0 đến 120 phút',
        start: on && !start && 'Nhập giờ bắt đầu',
        end: on && (!end ? 'Nhập giờ kết thúc' : end === start && 'Giờ kết thúc phải khác giờ bắt đầu'),
        otPercent: (!Number.isInteger(pct) || pct < 100 || pct > 400) && 'Từ 100 đến 400%',
      });
      if (!ok) return;
      const r = await savePayrollSettings({ hours: on ? { start, end } : null, workDays, lateGraceMinutes: graceMin, otPercent: pct });
      if (!r.ok) {
        const f = r.fields ?? {};
        fe.setErrors({ start: f['hours.start'], end: f['hours.end'], workDays: f['workDays'], grace: f['lateGraceMinutes'], otPercent: f['otPercent'] });
        return setError(r.error);
      }
      toast.success('Đã lưu giờ làm');
      onClose();
    });

  return (
    <Modal
      title="Giờ làm của shop"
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
        <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
          Ca thường chỉ tính công trong khung giờ và ngày làm này — vào ca sớm / ra ca muộn không được tính thêm, làm ngày nghỉ tự tính tăng ca. Vào ca trễ quá số
          phút cho phép, nhân viên phải ghi lý do trên máy bán hàng để chủ shop duyệt. Làm thêm giờ, chủ shop nhập ca <b>Tăng ca</b>.
        </p>
        <label className="row" style={{ gap: 8, fontSize: 14 }}>
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
          Chỉ tính công trong giờ làm của shop
        </label>
        <FormGrid>
          <Field label="Giờ bắt đầu" required={on} error={fe.errors.start}>
            <Input
              type="time"
              value={start}
              disabled={!on}
              onChange={(e) => {
                setStart(e.target.value);
                fe.clear('start');
              }}
            />
          </Field>
          <Field label="Giờ kết thúc" required={on} error={fe.errors.end} hint={on && end && end < start ? 'Kết thúc hôm sau (qua đêm)' : undefined}>
            <Input
              type="time"
              value={end}
              disabled={!on}
              onChange={(e) => {
                setEnd(e.target.value);
                fe.clear('end');
              }}
            />
          </Field>
          <Field label="Ngày làm trong tuần" full required error={fe.errors.workDays} hint="Ca thường vào ngày không chọn = tăng ca">
            <Row gap={10} style={{ flexWrap: 'wrap' }}>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <Checkbox
                  key={d}
                  label={WEEKDAY_LABEL[d]}
                  checked={workDays.includes(d)}
                  onChange={(checked) => {
                    setWorkDays((cur) => (checked ? [...cur, d].sort() : cur.filter((x) => x !== d)));
                    fe.clear('workDays');
                  }}
                />
              ))}
            </Row>
          </Field>
          <Field label="Cho phép trễ (phút)" error={fe.errors.grace} hint="Trễ trong mức này vẫn tính đúng giờ, không cần lý do">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={120}
              value={grace}
              disabled={!on}
              onChange={(e) => {
                setGrace(e.target.value);
                fe.clear('grace');
              }}
            />
          </Field>
          <Field label="Lương tăng ca (% giờ thường)" error={fe.errors.otPercent} hint="100% = bằng giờ thường; luật lao động: ngày thường ≥ 150%">
            <Input
              type="number"
              inputMode="numeric"
              min={100}
              max={400}
              step={10}
              value={otPercent}
              onChange={(e) => {
                setOtPercent(e.target.value);
                fe.clear('otPercent');
              }}
            />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}

function ShiftModal({
  month,
  shift,
  kind: initialKind,
  settings,
  employees,
  onClose,
}: {
  month: string;
  shift: Shift | null;
  kind: ShiftKind;
  settings: PayrollSettings;
  employees: Employee[];
  onClose: () => void;
}) {
  const toast = useToast();
  const inP = shift ? vnParts(shift.checkIn) : null;
  const outP = shift?.checkOut ? vnParts(shift.checkOut) : null;
  const today = vnParts(new Date().toISOString()).date;
  const [employeeId, setEmployeeId] = useState(shift?.employeeId ?? employees.find((e) => e.isActive)?.id ?? '');
  const [date, setDate] = useState(inP?.date ?? (today.startsWith(month) ? today : `${month}-01`));
  const [kind, setKind] = useState<ShiftKind>(initialKind);
  // Mặc định: công thường = giờ làm của shop; tăng ca = từ giờ đóng cửa
  const [from, setFrom] = useState(inP?.time ?? (initialKind === 'overtime' ? (settings.hours?.end ?? '17:00') : (settings.hours?.start ?? '08:00')));
  const [to, setTo] = useState(outP?.time ?? (shift || initialKind === 'overtime' ? '' : (settings.hours?.end ?? '17:00')));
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
        to: kind === 'overtime' && !to && 'Nhập giờ kết thúc tăng ca',
      });
      if (!ok) return;
      const r = await saveShift(shift?.id ?? null, { employeeId, checkIn: toIso(date, from), checkOut: to ? toIso(outDate, to) : null, kind, note: note.trim() || null });
      if (!r.ok) {
        const f = r.fields ?? {};
        fe.setErrors({ employeeId: f['employeeId'], from: f['checkIn'], to: f['checkOut'], note: f['note'] });
        return setError(r.error);
      }
      toast.success(shift ? 'Đã sửa ca làm' : kind === 'overtime' ? 'Đã thêm tăng ca' : 'Đã thêm công');
      onClose();
    });

  return (
    <Modal
      title={shift ? 'Sửa ca làm' : kind === 'overtime' ? 'Thêm tăng ca' : 'Thêm công'}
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
          <Field
            label="Loại"
            full
            hint={
              kind === 'overtime'
                ? `Tính đủ thời gian, trả ${settings.otPercent}% lương giờ thường`
                : settings.hours
                  ? `Chỉ tính trong giờ làm ${settings.hours.start} – ${settings.hours.end}`
                  : 'Tính đủ thời gian vào → ra'
            }
          >
            <Select value={kind} onChange={(e) => setKind(e.target.value as ShiftKind)}>
              {(Object.keys(SHIFT_KIND_LABEL) as ShiftKind[]).map((k) => (
                <option key={k} value={k}>
                  {SHIFT_KIND_LABEL[k]}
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
          <Field label={kind === 'overtime' ? 'Bắt đầu' : 'Giờ vào ca'} required error={fe.errors.from}>
            <Input
              type="time"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                fe.clear('from');
              }}
            />
          </Field>
          <Field
            label={kind === 'overtime' ? 'Kết thúc' : 'Giờ ra ca'}
            required={kind === 'overtime'}
            error={fe.errors.to}
            hint={to && to <= from ? 'Ra ca hôm sau (ca qua đêm)' : kind === 'overtime' ? undefined : 'Để trống nếu đang trong ca'}
          >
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
