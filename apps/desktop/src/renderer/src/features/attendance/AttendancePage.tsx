import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, ClipboardList, Delete, LogIn, LogOut, RefreshCw, X } from 'lucide-react';
import type { AttendanceEmployee, LateStatus, MyAttendance, PunchResult } from '@shared/ipc';
import { Alert, Badge, Button, EmptyState, IconButton, Modal, PageHeader, TableWrap, Textarea, type Tone, useToast } from '@pos/ui';
import './attendance.css';

const REFRESH_MS = 60_000;
const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const hm = (min: number) => `${Math.floor(min / 60)} giờ ${String(min % 60).padStart(2, '0')} phút`;
const hmShort = (min: number) => `${Math.floor(min / 60)}g${String(min % 60).padStart(2, '0')}`;
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dayLabel = (day: string) => `${DOW[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${day.slice(8, 10)}/${day.slice(5, 7)}`;

const LATE: Record<Exclude<LateStatus, 'excused'>, { label: string; tone: Tone }> = {
  pending: { label: 'Chờ duyệt', tone: 'warning' },
  approved: { label: 'Đã duyệt', tone: 'success' },
  rejected: { label: 'Không duyệt', tone: 'danger' },
};

/**
 * Chấm công tại quầy: nhân viên bấm tên mình → nhập PIN → vào ca / ra ca (tự biết đang ở trạng thái nào).
 * Vào ca trễ quá mức cho phép → nhập lý do, chủ shop duyệt ở Cổng chủ cửa hàng; nhân viên bấm “Xem công của tôi” để xem kết quả.
 * Dữ liệu trên máy chủ — chủ shop xem công, tính lương ở Cổng chủ cửa hàng.
 */
export function AttendancePage({ active }: { active: boolean }) {
  const [list, setList] = useState<AttendanceEmployee[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<AttendanceEmployee | null>(null);
  const [done, setDone] = useState<PunchResult | null>(null);
  // Chế độ xem công: bấm tên → PIN → bảng công (không vào / ra ca)
  const [viewing, setViewing] = useState(false);
  const [mine, setMine] = useState<MyAttendance | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await window.pos.attendance.employees());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [active, load]);

  const working = list?.filter((e) => e.openSince).length ?? 0;

  return (
    <div className="page attendance-page">
      <PageHeader
        title="Chấm công"
        subtitle={
          !list
            ? 'Đang tải…'
            : viewing
              ? 'Bấm tên mình rồi nhập PIN để xem công và kết quả duyệt đi trễ'
              : `${working}/${list.length} nhân viên đang trong ca · bấm tên mình rồi nhập PIN để vào ca / ra ca`
        }
        actions={
          <>
            <Button icon={viewing ? X : ClipboardList} variant={viewing ? 'primary' : undefined} onClick={() => setViewing((v) => !v)}>
              {viewing ? 'Thoát xem công' : 'Xem công của tôi'}
            </Button>
            <IconButton icon={RefreshCw} label="Tải lại" onClick={() => void load()} />
          </>
        }
      />
      {error && <Alert className="mb">{error}</Alert>}
      {list && list.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Chưa có nhân viên" description="Chủ cửa hàng thêm nhân viên và đặt PIN ở Cổng chủ cửa hàng → Nhân viên." />
      ) : (
        <div className="attendance-grid">
          {list?.map((e) => (
            <button key={e.id} type="button" className={`attendance-card${e.openSince ? ' attendance-card--in' : ''}`} onClick={() => setPicked(e)} disabled={!e.hasPin}>
              <span className="attendance-card__avatar">{e.name.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? '?'}</span>
              <span className="attendance-card__name">{e.name}</span>
              <span className="attendance-card__pos">{e.position ?? ' '}</span>
              <span className="attendance-card__state">
                {!e.hasPin
                  ? 'Chưa có PIN — báo chủ shop'
                  : e.openSince
                    ? `Trong ca từ ${time.format(new Date(e.openSince))}`
                    : e.lateMinutes
                      ? `Chưa vào ca · đang trễ ${e.lateMinutes} phút`
                      : 'Chưa vào ca'}
              </span>
            </button>
          ))}
        </div>
      )}
      {picked && (
        <PinModal
          employee={picked}
          viewing={viewing}
          onClose={() => setPicked(null)}
          onDone={(r) => {
            setPicked(null);
            setDone(r);
            void load();
          }}
          onViewed={(m) => {
            setPicked(null);
            setMine(m);
          }}
        />
      )}
      {done && <DoneModal result={done} onClose={() => setDone(null)} />}
      {mine && (
        <MyAttendanceModal
          data={mine}
          onClose={() => {
            setMine(null);
            setViewing(false);
          }}
        />
      )}
    </div>
  );
}

function PinModal({
  employee,
  viewing,
  onClose,
  onDone,
  onViewed,
}: {
  employee: AttendanceEmployee;
  viewing: boolean;
  onClose: () => void;
  onDone: (r: PunchResult) => void;
  onViewed: (m: MyAttendance) => void;
}) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const goingOut = !!employee.openSince;
  // Vào ca trễ: máy biết trước (danh sách) hoặc máy chủ báo khi bấm (đồng hồ đã qua giờ cho phép)
  const [askReason, setAskReason] = useState(!viewing && !goingOut && !!employee.lateMinutes);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const submit = async (value = pin) => {
    if (busy) return;
    setError(null);
    if (askReason && !reason.trim()) return setReasonError('Nhập lý do đi trễ để chủ shop duyệt');
    if (!/^\d{4,6}$/.test(value)) return setPinError(value ? 'PIN gồm 4–6 chữ số' : 'Nhập PIN chấm công');
    setBusy(true);
    try {
      if (viewing) onViewed(await window.pos.attendance.mine(employee.id, value));
      else onDone(await window.pos.attendance.punch(employee.id, value, askReason ? reason : undefined));
    } catch (e) {
      const msg = (e as Error).message;
      // Máy chủ báo đi trễ → hỏi lý do, giữ PIN đã nhập
      if (/lý do/.test(msg)) {
        setAskReason(true);
        setReasonError(msg);
        return;
      }
      setPin('');
      // Sai PIN → báo dưới ô PIN; lỗi khác (mạng, máy chủ) → báo trên cùng
      if (/PIN/.test(msg)) setPinError(msg);
      else {
        setError(msg);
        toast.error(viewing ? 'Không xem được công' : 'Không chấm công được', msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const edit = (next: (p: string) => string) => {
    setPin(next);
    setPinError(null);
  };
  const press = (d: string) => edit((p) => (p.length < 6 ? p + d : p));

  return (
    <Modal
      title={viewing ? 'Xem công' : goingOut ? 'Ra ca' : 'Vào ca'}
      subtitle={`${employee.name} — nhập PIN chấm công`}
      size="sm"
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" block icon={viewing ? ClipboardList : goingOut ? LogOut : LogIn} loading={busy}>
          {viewing ? 'Xem công' : goingOut ? 'Ra ca' : 'Vào ca'}
        </Button>
      }
    >
      {error && <Alert className="mb">{error}</Alert>}
      {askReason && (
        <div className="late-reason">
          <label htmlFor="late-reason">
            Lý do đi trễ{employee.lateMinutes ? ` (trễ ${employee.lateMinutes} phút)` : ''} <span className="text-danger">*</span>
          </label>
          <Textarea
            id="late-reason"
            rows={2}
            maxLength={300}
            autoFocus
            value={reason}
            placeholder="Kẹt xe, ốm, việc gia đình…"
            aria-invalid={!!reasonError}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
          />
          {reasonError && <p className="ui-field__error">{reasonError}</p>}
          <p className="late-reason__hint">Chủ shop duyệt thì ngày này tính đủ công như đúng giờ; không duyệt thì tính từ giờ vào ca thực tế.</p>
        </div>
      )}
      <input
        className="pin-display"
        autoFocus={!askReason}
        inputMode="numeric"
        type="password"
        value={pin}
        maxLength={6}
        onChange={(e) => edit(() => e.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-label="PIN"
        aria-invalid={!!pinError}
        style={pinError ? { borderColor: 'var(--danger)', marginBottom: 6 } : undefined}
      />
      {pinError && (
        <p className="ui-field__error" style={{ margin: '0 0 12px', textAlign: 'center' }}>
          {pinError}
        </p>
      )}
      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => edit(() => '')}>
          Xoá
        </button>
        <button type="button" onClick={() => press('0')}>
          0
        </button>
        <button type="button" onClick={() => edit((p) => p.slice(0, -1))} aria-label="Xoá 1 số">
          <Delete size={20} />
        </button>
      </div>
    </Modal>
  );
}

function DoneModal({ result, onClose }: { result: PunchResult; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [onClose]);
  const isIn = result.action === 'in';
  return (
    <Modal title={isIn ? 'Đã vào ca' : 'Đã ra ca'} hideHeader size="sm" onClose={onClose}>
      <div className={`punch-done${isIn ? '' : ' punch-done--out'}`}>
        {isIn ? <LogIn size={40} /> : <LogOut size={40} />}
        <h2>
          {isIn ? 'Chào' : 'Tạm biệt'} {result.name}!
        </h2>
        <p>
          {isIn ? 'Vào ca' : 'Ra ca'} lúc <b>{time.format(new Date(result.at))}</b>
          {isIn && result.lateStatus === 'pending' && (
            <>
              <br />
              Trễ {result.lateMinutes} phút — đã gửi lý do, chờ chủ shop duyệt
            </>
          )}
          {!isIn && (
            <>
              <br />
              Ca này làm {hm(result.minutes)}
            </>
          )}
        </p>
      </div>
    </Modal>
  );
}

/** Công ~35 ngày gần đây của nhân viên + trạng thái duyệt đi trễ. */
function MyAttendanceModal({ data, onClose }: { data: MyAttendance; onClose: () => void }) {
  const pending = data.shifts.filter((x) => x.lateStatus === 'pending').length;
  return (
    <Modal title={`Công của ${data.name}`} subtitle="35 ngày gần đây" size="lg" onClose={onClose}>
      {pending > 0 && <Alert tone="warning" className="mb">{`${pending} ngày đi trễ đang chờ chủ shop duyệt`}</Alert>}
      {data.shifts.length === 0 ? (
        <p className="muted">Chưa có ca làm nào.</p>
      ) : (
        <TableWrap>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Vào – Ra</th>
                <th className="num">Tính công</th>
                <th>Đi trễ</th>
              </tr>
            </thead>
            <tbody>
              {data.shifts.map((x) => (
                <tr key={x.id}>
                  <td className="nowrap">
                    <b>{dayLabel(x.day)}</b>
                    {x.kind === 'overtime' && (
                      <>
                        {' '}
                        <Badge tone="primary">Tăng ca</Badge>
                      </>
                    )}
                  </td>
                  <td className="nowrap">
                    {time.format(new Date(x.checkIn))} – {x.checkOut ? time.format(new Date(x.checkOut)) : 'đang trong ca'}
                  </td>
                  <td className="num">{x.minutes !== null ? hmShort(x.minutes) : '—'}</td>
                  <td>
                    {x.lateStatus && x.lateStatus !== 'excused' ? (
                      <>
                        <Badge tone={LATE[x.lateStatus].tone}>{`Trễ ${x.lateMinutes} phút · ${LATE[x.lateStatus].label}`}</Badge>
                        {x.lateReason && <div className="cell-sub">{x.lateReason}</div>}
                      </>
                    ) : x.lateStatus === 'excused' ? (
                      <span className="cell-sub">{`Trễ ${x.lateMinutes} phút (cho phép)`}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Modal>
  );
}
