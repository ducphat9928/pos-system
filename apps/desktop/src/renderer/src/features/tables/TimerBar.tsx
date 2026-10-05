import { Pause, Play, Square, Timer } from 'lucide-react';
import { formatMinutes } from '@pos/shared-types';
import type { TimerView } from '@shared/ipc';
import { Button, cx, formatVnd } from '@pos/ui';

interface Props {
  timer: TimerView | null;
  /** Đơn còn mở để thao tác (không phải đang chờ chuyển khoản). */
  editable: boolean;
  busy: boolean;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** Đồng hồ tính giờ của phòng (karaoke, bida…): số phút đã dùng, giá đang áp dụng, tiền tạm tính. */
export function TimerBar({ timer, editable, busy, onStart, onPause, onResume, onStop }: Props) {
  if (!timer) {
    return (
      <div className="timer-bar timer-bar--idle">
        <Timer size={20} />
        <span>Phòng tính tiền theo giờ — bấm bắt đầu khi khách vào.</span>
        {editable && (
          <div className="timer-bar__actions">
            <Button variant="primary" icon={Play} loading={busy} onClick={onStart}>
              Bắt đầu tính giờ
            </Button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={cx('timer-bar', timer.paused && 'timer-bar--paused')}>
      {timer.paused ? <Pause size={22} /> : <Timer size={22} />}
      <span className="timer-bar__clock">{formatMinutes(timer.minutes)}</span>
      <div className="timer-bar__meta">
        <span>
          Vào lúc {clock(timer.startedAt)} · {timer.rateName} · {formatVnd(timer.pricePerHourNow)} ₫/giờ
          {timer.paused && ' · đang tạm dừng'}
        </span>
        <span>
          Tạm tính <b>{formatVnd(timer.amount)} ₫</b>
          {timer.billedMinutes !== timer.minutes && ` (tính ${formatMinutes(timer.billedMinutes)})`}
        </span>
      </div>
      {editable && (
        <div className="timer-bar__actions">
          {timer.paused ? (
            <Button icon={Play} disabled={busy} onClick={onResume}>
              Tiếp tục
            </Button>
          ) : (
            <Button icon={Pause} disabled={busy} onClick={onPause}>
              Tạm dừng
            </Button>
          )}
          <Button variant="danger-ghost" icon={Square} disabled={busy} onClick={onStop}>
            Dừng giờ
          </Button>
        </div>
      )}
    </div>
  );
}
