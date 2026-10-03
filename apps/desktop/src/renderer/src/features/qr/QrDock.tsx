import { useEffect, useRef, useState } from 'react';
import { Check, QrCode, X } from 'lucide-react';
import type { QrRequest } from '@shared/ipc';
import { Button, Field, formatVnd, Input, Modal, Stack, useToast } from '@pos/ui';
import { useQrRequests } from '../../hooks/useQrRequests';
import { announce } from '../../lib/speech';
import { minutesSince } from '../tables/time';
import '../tables/tables.css';
import './qr.css';

const REASONS = ['Hết món', 'Quán sắp đóng cửa', 'Gọi trùng — đã có trong đơn'];

/**
 * Khung báo yêu cầu gọi món QR (góc dưới trái, mọi màn hình): đọc loa "Bàn 5 gọi món",
 * bấm để xem chi tiết rồi Nhận (món vào đơn của bàn) hoặc Từ chối.
 */
export function QrDock({ onOrdersChanged }: { onOrdersChanged: () => void }) {
  const toast = useToast();
  const { requests } = useQrRequests(true);
  const [open, setOpen] = useState<QrRequest | null>(null);
  const seen = useRef<Set<number> | null>(null);

  // Đọc loa yêu cầu mới (lần đầu mở app chỉ ghi nhận, không đọc dồn)
  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(requests.map((r) => r.id));
      return;
    }
    const fresh = requests.filter((r) => !seen.current!.has(r.id));
    for (const r of fresh) seen.current.add(r.id);
    if (fresh.length) void announce([...new Set(fresh.map((r) => r.tableName))].map((t) => `${t} gọi món`).join('. '));
  }, [requests]);

  // Yêu cầu đang mở bị máy khác xử lý → đóng modal
  useEffect(() => {
    if (open && !requests.some((r) => r.id === open.id)) setOpen(null);
  }, [requests, open]);

  if (requests.length === 0) return null;

  return (
    <>
      <div className="qr-dock" role="status">
        <div className="qr-dock__head">
          <QrCode size={16} /> Gọi món QR · {requests.length}
        </div>
        {requests.slice(0, 4).map((r) => (
          <button key={r.id} type="button" className="qr-dock__item" onClick={() => setOpen(r)}>
            <span className="qr-dock__table">{r.tableName}</span>
            <span className="qr-dock__meta">
              {r.items.reduce((n, i) => n + i.qty, 0)} món · {formatVnd(r.total)} ₫ · {minutesSince(r.createdAt)}
            </span>
          </button>
        ))}
        {requests.length > 4 && <div className="qr-dock__more">+{requests.length - 4} yêu cầu nữa</div>}
      </div>
      {open && (
        <QrRequestModal
          request={open}
          onClose={() => setOpen(null)}
          onDone={(msg) => {
            setOpen(null);
            onOrdersChanged();
            toast.show(msg);
          }}
          onError={(m) => toast.error('Không xử lý được', m)}
        />
      )}
    </>
  );
}

function QrRequestModal({
  request,
  onClose,
  onDone,
  onError,
}: {
  request: QrRequest;
  onClose: () => void;
  onDone: (msg: { tone: 'success' | 'info'; title: string; description?: string }) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState<'accept' | 'reject' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const accept = async () => {
    if (busy) return;
    setBusy('accept');
    try {
      const r = await window.pos.qr.accept(request.id);
      onDone({
        tone: r.skipped.length ? 'info' : 'success',
        title: `Đã nhận món cho ${request.tableName}`,
        description: [
          r.kitchen?.printed ? `Đã in phiếu bếp ${r.kitchen.sent} món` : null,
          r.skipped.length ? `Không có trên máy này: ${r.skipped.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      });
    } catch (e) {
      onError((e as Error).message);
      setBusy(null);
    }
  };

  const reject = async () => {
    if (busy) return;
    setBusy('reject');
    try {
      await window.pos.qr.reject(request.id, reason || null);
      onDone({ tone: 'info', title: `Đã từ chối yêu cầu của ${request.tableName}` });
    } catch (e) {
      onError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Modal
      title={`${request.tableName} gọi món`}
      subtitle={`Qua mã QR · ${minutesSince(request.createdAt)} trước`}
      size="sm"
      onClose={onClose}
      hotkeys={rejecting ? undefined : { Enter: () => void accept() }}
      footer={
        rejecting ? (
          <>
            <Button variant="ghost" onClick={() => setRejecting(false)}>
              Quay lại
            </Button>
            <Button variant="danger" icon={X} loading={busy === 'reject'} onClick={() => void reject()}>
              Từ chối
            </Button>
          </>
        ) : (
          <>
            <Button variant="danger-ghost" icon={X} disabled={!!busy} onClick={() => setRejecting(true)}>
              Từ chối
            </Button>
            <span className="spacer" />
            <Button variant="primary" icon={Check} shortcut="Enter" loading={busy === 'accept'} onClick={() => void accept()}>
              Nhận món
            </Button>
          </>
        )
      }
    >
      {rejecting ? (
        <Stack gap={12}>
          <Field label="Lý do (khách sẽ thấy trên điện thoại)">
            <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Không bắt buộc" />
          </Field>
          <div className="note-chips">
            {REASONS.map((r) => (
              <button key={r} type="button" className="note-chip" aria-pressed={reason === r} onClick={() => setReason(r)}>
                {r}
              </button>
            ))}
          </div>
        </Stack>
      ) : (
        <Stack gap={12}>
          <ul className="qr-items">
            {request.items.map((i, k) => (
              <li key={k}>
                <b className="qr-items__qty">{i.qty}</b>
                <span className="qr-items__name">
                  {i.name}
                  {i.note && <span className="qr-items__note">* {i.note}</span>}
                </span>
                <span className="qr-items__price">{formatVnd(i.qty * i.unitPrice)}</span>
              </li>
            ))}
          </ul>
          {request.note && <div className="qr-note">Ghi chú: {request.note}</div>}
          <div className="qr-total">
            <span>Tạm tính</span>
            <b>{formatVnd(request.total)} ₫</b>
          </div>
        </Stack>
      )}
    </Modal>
  );
}
