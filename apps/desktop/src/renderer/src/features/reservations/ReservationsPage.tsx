import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, DoorOpen, Pencil, UserX, XCircle } from 'lucide-react';
import { RESERVATION_STATUS_LABEL, type ReservationStatus } from '@pos/shared-types';
import type { ReservationView } from '@shared/ipc';
import { Badge, Button, EmptyState, IconButton, Input, Modal, PageHeader, Row, Stat, TableWrap, formatVnd, useHotkeys, useToast, type Tone } from '@pos/ui';
import { ReservationModal } from './ReservationModal';
import './reservations.css';

interface Props {
  active: boolean;
  /** Khách tới ở bàn đã xếp → mở bàn đó. */
  onOpenTable: (tableId: string) => void;
}

const POLL_MS = 30_000;
const TONE: Record<ReservationStatus, Tone> = { booked: 'primary', arrived: 'success', cancelled: 'neutral', no_show: 'danger' };

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayRange = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return [new Date(y, m - 1, d).toISOString(), new Date(y, m - 1, d + 1).toISOString()] as const;
};
const shiftDay = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return localDay(new Date(y, m - 1, d + n));
};
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const endOf = (r: ReservationView) => new Date(Date.parse(r.startAt) + r.durationMinutes * 60_000).toISOString();
const lateMinutes = (r: ReservationView) => Math.floor((Date.now() - Date.parse(r.startAt)) / 60_000);

/** Đặt chỗ / lịch hẹn theo ngày: khách tới → mở bàn; huỷ (hoàn cọc / giữ cọc); khách không tới. */
export function ReservationsPage({ active, onOpenTable }: Props) {
  const toast = useToast();
  const [day, setDay] = useState(() => localDay(new Date()));
  const [list, setList] = useState<ReservationView[] | null>(null);
  const [editing, setEditing] = useState<ReservationView | 'new' | null>(null);
  const [cancelling, setCancelling] = useState<ReservationView | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const [from, to] = dayRange(day);
    void window.pos.reservations.list(from, to).then(setList);
  }, [day]);

  useEffect(() => {
    if (!active) return;
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [active, load]);

  useHotkeys({ F3: () => setEditing('new') }, { enabled: active && !editing && !cancelling });

  const staffNames = useMemo(() => [...new Set((list ?? []).map((r) => r.staffName).filter((n): n is string => !!n))], [list]);
  const open = (list ?? []).filter((r) => r.status === 'booked').length;
  const arrived = (list ?? []).filter((r) => r.status === 'arrived').length;
  const today = localDay(new Date());

  const run = async (fn: () => Promise<ReservationView>, ok: string, errorTitle: string) => {
    setBusy(true);
    try {
      const r = await fn();
      toast.success(ok);
      load();
      return r;
    } catch (e) {
      toast.error(errorTitle, (e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const checkIn = async (r: ReservationView) => {
    const res = await run(() => window.pos.reservations.checkIn(r.id), `${r.customerName} đã tới`, 'Không nhận khách được');
    if (res?.tableId) onOpenTable(res.tableId);
  };

  return (
    <div className="page resv-page">
      <PageHeader
        title="Đặt chỗ / lịch hẹn"
        actions={
          <Row gap={8}>
            {list && <Stat label="Chờ tới / đã tới" value={`${open} / ${arrived}`} />}
            <Button variant="primary" icon={CalendarPlus} shortcut="F3" onClick={() => setEditing('new')}>
              Đặt chỗ mới
            </Button>
          </Row>
        }
      />

      <Row gap={8} className="resv-days">
        <IconButton icon={ChevronLeft} label="Ngày trước" variant="secondary" onClick={() => setDay(shiftDay(day, -1))} />
        <div className="resv-days__date">
          <Input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Ngày" />
        </div>
        <IconButton icon={ChevronRight} label="Ngày sau" variant="secondary" onClick={() => setDay(shiftDay(day, 1))} />
        {day !== today && (
          <Button variant="ghost" onClick={() => setDay(today)}>
            Hôm nay
          </Button>
        )}
        <span className="muted">{new Date(dayRange(day)[0]).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' })}</span>
      </Row>

      {list && list.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Chưa có lịch đặt ngày này" description="Bấm Đặt chỗ mới (F3) khi khách gọi điện / nhắn đặt bàn, đặt phòng hoặc hẹn làm dịch vụ." />
      ) : (
        <TableWrap>
          <table className="ui-table resv-table">
            <thead>
              <tr>
                <th style={{ width: 110 }}>Giờ</th>
                <th>Khách</th>
                <th>Chỗ / nhân viên</th>
                <th style={{ width: 110 }}>Cọc</th>
                <th style={{ width: 130 }}>Trạng thái</th>
                <th style={{ width: 210 }} />
              </tr>
            </thead>
            <tbody>
              {(list ?? []).map((r) => (
                <tr key={r.id} className={r.status === 'cancelled' || r.status === 'no_show' ? 'resv-row--closed' : undefined}>
                  <td>
                    <b>{hhmm(r.startAt)}</b>
                    <div className="muted">→ {hhmm(endOf(r))}</div>
                  </td>
                  <td>
                    <b>{r.customerName}</b>
                    {r.partySize > 1 && <span className="muted"> · {r.partySize} người</span>}
                    <div className="muted">{[r.phone, r.service].filter(Boolean).join(' · ') || '—'}</div>
                    {r.note && <div className="resv-note">{r.note}</div>}
                  </td>
                  <td>
                    {r.tableName ?? <span className="muted">Chưa xếp chỗ</span>}
                    {r.staffName && <div className="muted">NV: {r.staffName}</div>}
                  </td>
                  <td>
                    {r.deposit > 0 ? (
                      <>
                        {formatVnd(r.deposit)} ₫<div className="muted">{r.depositMethod === 'bank' ? 'Chuyển khoản' : 'Tiền mặt'}</div>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {r.late ? <Badge tone="danger">Trễ {lateMinutes(r)} phút</Badge> : <Badge tone={TONE[r.status]}>{RESERVATION_STATUS_LABEL[r.status]}</Badge>}
                  </td>
                  <td>
                    <Row gap={4} style={{ justifyContent: 'flex-end' }}>
                      {r.status === 'booked' && (
                        <>
                          <Button size="sm" variant="primary" icon={DoorOpen} disabled={busy} onClick={() => void checkIn(r)}>
                            Khách tới
                          </Button>
                          <IconButton size="sm" variant="ghost" icon={Pencil} label="Sửa" onClick={() => setEditing(r)} />
                          <IconButton
                            size="sm"
                            variant="ghost"
                            icon={UserX}
                            label="Khách không tới (giữ cọc)"
                            disabled={busy}
                            onClick={() =>
                              confirm(`Đánh dấu ${r.customerName} không tới?${r.deposit > 0 ? ' Tiền cọc được giữ lại.' : ''}`) &&
                              void run(() => window.pos.reservations.noShow(r.id), 'Đã đánh dấu không tới', 'Không cập nhật được')
                            }
                          />
                          <IconButton size="sm" variant="danger-ghost" icon={XCircle} label="Huỷ lịch" disabled={busy} onClick={() => setCancelling(r)} />
                        </>
                      )}
                      {r.status === 'arrived' && r.tableId && (
                        <Button size="sm" icon={DoorOpen} onClick={() => onOpenTable(r.tableId!)}>
                          Mở {r.tableName}
                        </Button>
                      )}
                    </Row>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}

      {editing && (
        <ReservationModal
          editing={editing === 'new' ? null : editing}
          day={day}
          staffNames={staffNames}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            setEditing(null);
            toast.success(editing === 'new' ? `Đã đặt lịch ${r.customerName} lúc ${hhmm(r.startAt)}` : 'Đã lưu lịch');
            const d = localDay(new Date(r.startAt));
            if (d !== day) setDay(d);
            else load();
          }}
        />
      )}

      {cancelling && (
        <Modal
          title={`Huỷ lịch của ${cancelling.customerName}?`}
          size="sm"
          onClose={() => setCancelling(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCancelling(null)}>
                Không huỷ
              </Button>
              {cancelling.deposit > 0 && (
                <Button
                  variant="danger-ghost"
                  loading={busy}
                  onClick={async () => {
                    if (await run(() => window.pos.reservations.cancel(cancelling.id, false), 'Đã huỷ lịch, giữ cọc', 'Không huỷ được')) setCancelling(null);
                  }}
                >
                  Huỷ, giữ cọc
                </Button>
              )}
              <Button
                variant="danger"
                icon={XCircle}
                loading={busy}
                onClick={async () => {
                  const msg = cancelling.deposit > 0 ? 'Đã huỷ lịch, ghi phiếu chi hoàn cọc' : 'Đã huỷ lịch';
                  if (await run(() => window.pos.reservations.cancel(cancelling.id, true), msg, 'Không huỷ được')) setCancelling(null);
                }}
              >
                {cancelling.deposit > 0 ? `Huỷ & hoàn ${formatVnd(cancelling.deposit)} ₫` : 'Huỷ lịch'}
              </Button>
            </>
          }
        >
          <p>
            Hẹn {hhmm(cancelling.startAt)} {new Date(cancelling.startAt).toLocaleDateString('vi-VN')}
            {cancelling.tableName ? ` · ${cancelling.tableName}` : ''}.
            {cancelling.deposit > 0 && ' Hoàn cọc sẽ ghi một phiếu chi "Hoàn tiền cọc" ở Thu chi.'}
          </p>
        </Modal>
      )}
    </div>
  );
}
