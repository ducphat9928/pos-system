import { useCallback, useEffect, useMemo, useState } from 'react';
import { Armchair, CalendarClock, Clock, Pause, Settings2, Timer } from 'lucide-react';
import { formatMinutes } from '@pos/shared-types';
import type { TableView } from '@shared/ipc';
import { Button, cx, EmptyState, formatVnd, PageHeader } from '@pos/ui';
import { useFeature, useShopType, useShopWords } from '../../hooks/useLicense';
import { useQrRequests } from '../../hooks/useQrRequests';
import { TableManageModal } from './TableManageModal';
import { TableOrderView } from './TableOrderView';
import { TimeRatesModal } from './TimeRatesModal';
import { minutesSince } from './time';
import './tables.css';

const POLL_MS = 5_000;

interface Props {
  active: boolean;
  /** Mở thẳng một bàn (khách đặt chỗ vừa tới). */
  focus?: { key: number; tableId: string } | null;
  /** Đổi mỗi lần bấm thanh bên → đóng bàn đang mở, về sơ đồ. */
  navKey?: number;
  onOrdersChanged: () => void;
  onOpenSettings: () => void;
}

/** Sơ đồ bàn (bước I1): bấm bàn để gọi món / thanh toán. Dữ liệu lấy lại định kỳ (máy khác có thể vừa gọi món). */
export function TablesPage({ active, focus, navKey, onOrdersChanged, onOpenSettings }: Props) {
  const seat = useShopType().seatLabel.toLowerCase(); // "bàn" / "ghế" theo loại hình cửa hàng
  const { item } = useShopWords();
  const [tables, setTables] = useState<TableView[] | null>(null);
  const [area, setArea] = useState<string>('__all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [rating, setRating] = useState(false);
  const timeBilling = useFeature('timeBilling');
  const kitchen = useFeature('kitchenPrint');
  const [, setTick] = useState(0);
  const qr = useQrRequests(useFeature('qrOrder'));
  const qrByTable = useMemo(() => new Set(qr.requests.map((r) => r.tableId)), [qr.requests]);

  const load = useCallback(() => void window.pos.tables.list().then(setTables), []);

  useEffect(() => {
    if (!focus) return;
    load();
    setOpenId(focus.tableId);
  }, [focus, load]);

  useEffect(() => setOpenId(null), [navKey]);

  useEffect(() => {
    if (!active || openId) return;
    load();
    const t = setInterval(() => {
      load();
      setTick((n) => n + 1); // cập nhật số phút đang ngồi
    }, POLL_MS);
    return () => clearInterval(t);
  }, [active, openId, load]);

  const areas = useMemo(() => [...new Set((tables ?? []).map((t) => t.area ?? ''))].filter(Boolean), [tables]);
  const opened = tables?.find((t) => t.id === openId);

  if (opened) {
    return (
      <TableOrderView
        key={opened.id}
        table={opened}
        tables={tables ?? []}
        active={active}
        onBack={() => {
          setOpenId(null);
          load();
        }}
        onMoved={(toId) => {
          load();
          setOpenId(toId);
        }}
        onOrdersChanged={onOrdersChanged}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  const shown = (tables ?? []).filter((t) => area === '__all' || (t.area ?? '') === area);
  const busy = (tables ?? []).filter((t) => t.order).length;

  return (
    <div className="page tables-page">
      <PageHeader
        title={`Sơ đồ ${seat}`}
        actions={
          <>
            {tables && tables.length > 0 && (
              <span className="tables-occupancy">
                <span className="tables-occupancy__dot" />
                Đang phục vụ
                <b>
                  {busy}/{tables.length}
                </b>
              </span>
            )}
            {timeBilling && (
              <Button icon={Timer} onClick={() => setRating(true)}>
                Giá theo giờ
              </Button>
            )}
            <Button icon={Settings2} onClick={() => setManaging(true)}>
              Quản lý {seat}
            </Button>
          </>
        }
      />

      {tables && tables.length === 0 ? (
        <EmptyState
          icon={Armchair}
          title={`Chưa có ${seat} nào`}
          description={kitchen ? `Thêm ${seat} để gọi món tại ${seat}, gửi phiếu bếp và thanh toán theo ${seat}.` : `Thêm ${seat} để ghi ${item} và thanh toán theo từng ${seat}.`}
          action={
            <Button variant="primary" icon={Settings2} onClick={() => setManaging(true)}>
              Thêm {seat}
            </Button>
          }
        />
      ) : (
        <>
          {areas.length > 0 && (
            <div className="table-areas">
              {[{ id: '__all', label: 'Tất cả' }, ...areas.map((a) => ({ id: a, label: a }))].map((a) => (
                <button key={a.id} type="button" className={cx('table-area', area === a.id && 'table-area--active')} onClick={() => setArea(a.id)}>
                  {a.label}
                </button>
              ))}
            </div>
          )}
          <div className="table-grid">
            {shown.map((t) => (
              <button
                key={t.id}
                type="button"
                className={cx('table-card', t.order && 'table-card--busy', qrByTable.has(t.id) && 'table-card--qr', t.order?.status === 'pending_payment' && 'table-card--pending')}
                onClick={() => setOpenId(t.id)}
              >
                <span className="table-card__name" title={t.name}>
                  {t.name}
                </span>
                {qrByTable.has(t.id) && <span className="table-card__qr">Gọi món QR</span>}
                {t.reservation && (
                  <span className={cx('table-card__resv', t.reservation.late && 'table-card__resv--late')}>
                    <CalendarClock size={12} /> {t.reservation.late ? 'Trễ · ' : 'Đặt '}
                    {new Date(t.reservation.startAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · {t.reservation.customerName}
                    {t.reservation.partySize > 1 ? ` (${t.reservation.partySize})` : ''}
                  </span>
                )}
                {t.order ? (
                  <>
                    <span className="table-card__total">{formatVnd(t.order.total + (t.timer?.amount ?? 0))} ₫</span>
                    {t.timer ? (
                      <span className={cx('table-card__timer', t.timer.paused && 'table-card__timer--paused')}>
                        {t.timer.paused ? <Pause size={13} /> : <Timer size={13} />} {formatMinutes(t.timer.minutes)}
                        {t.timer.paused ? ' · tạm dừng' : ''}
                        {t.order.itemCount > 0 ? ` · ${t.order.itemCount} ${item}` : ''}
                      </span>
                    ) : (
                      <span className="table-card__meta">
                        <Clock size={13} /> {minutesSince(t.order.openedAt)} · {t.order.itemCount} {item}
                      </span>
                    )}
                    {t.order.status === 'pending_payment' ? (
                      <span className="table-card__tag table-card__tag--warn">Chờ chuyển khoản</span>
                    ) : (
                      kitchen && t.order.unsentCount > 0 && <span className="table-card__tag">{t.order.unsentCount} món chưa gửi bếp</span>
                    )}
                  </>
                ) : (
                  <span className="table-card__free">Trống</span>
                )}
              </button>
            ))}
          </div>
        </>
      )}

      {rating && (
        <TimeRatesModal
          onChanged={load}
          onClose={() => {
            setRating(false);
            load();
          }}
        />
      )}

      {managing && tables && (
        <TableManageModal
          tables={tables}
          onChanged={load}
          onClose={() => {
            setManaging(false);
            load();
          }}
        />
      )}
    </div>
  );
}
