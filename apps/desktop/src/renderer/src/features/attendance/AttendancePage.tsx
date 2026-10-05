import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Delete, LogIn, LogOut, RefreshCw } from 'lucide-react';
import type { AttendanceEmployee, PunchResult } from '@shared/ipc';
import { Alert, Button, EmptyState, IconButton, Modal, PageHeader, useToast } from '@pos/ui';
import './attendance.css';

const REFRESH_MS = 60_000;
const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const hm = (min: number) => `${Math.floor(min / 60)} giờ ${String(min % 60).padStart(2, '0')} phút`;

/**
 * Chấm công tại quầy: nhân viên bấm tên mình → nhập PIN → vào ca / ra ca (tự biết đang ở trạng thái nào).
 * Dữ liệu trên máy chủ — chủ shop xem công, tính lương ở Cổng chủ cửa hàng.
 */
export function AttendancePage({ active }: { active: boolean }) {
  const [list, setList] = useState<AttendanceEmployee[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<AttendanceEmployee | null>(null);
  const [done, setDone] = useState<PunchResult | null>(null);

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
        subtitle={list ? `${working}/${list.length} nhân viên đang trong ca · bấm tên mình rồi nhập PIN để vào ca / ra ca` : 'Đang tải…'}
        actions={<IconButton icon={RefreshCw} label="Tải lại" onClick={() => void load()} />}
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
                {!e.hasPin ? 'Chưa có PIN — báo chủ shop' : e.openSince ? `Trong ca từ ${time.format(new Date(e.openSince))}` : 'Chưa vào ca'}
              </span>
            </button>
          ))}
        </div>
      )}
      {picked && (
        <PinModal
          employee={picked}
          onClose={() => setPicked(null)}
          onDone={(r) => {
            setPicked(null);
            setDone(r);
            void load();
          }}
        />
      )}
      {done && <DoneModal result={done} onClose={() => setDone(null)} />}
    </div>
  );
}

function PinModal({ employee, onClose, onDone }: { employee: AttendanceEmployee; onClose: () => void; onDone: (r: PunchResult) => void }) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const goingOut = !!employee.openSince;

  const submit = async (value = pin) => {
    if (busy) return;
    setError(null);
    if (!/^\d{4,6}$/.test(value)) return setPinError(value ? 'PIN gồm 4–6 chữ số' : 'Nhập PIN chấm công');
    setBusy(true);
    try {
      onDone(await window.pos.attendance.punch(employee.id, value));
    } catch (e) {
      const msg = (e as Error).message;
      setPin('');
      // Sai PIN → báo dưới ô PIN; lỗi khác (mạng, máy chủ) → báo trên cùng
      if (/PIN/.test(msg)) setPinError(msg);
      else {
        setError(msg);
        toast.error('Không chấm công được', msg);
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
      title={goingOut ? 'Ra ca' : 'Vào ca'}
      subtitle={`${employee.name} — nhập PIN chấm công`}
      size="sm"
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" block icon={goingOut ? LogOut : LogIn} loading={busy}>
          {goingOut ? 'Ra ca' : 'Vào ca'}
        </Button>
      }
    >
      {error && <Alert className="mb">{error}</Alert>}
      <input
        className="pin-display"
        autoFocus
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
