'use client';

import { useState, useTransition } from 'react';
import { Check, CheckCircle2, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Field, Modal, Textarea, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { reviewCashEntry } from '../../actions';

export interface CashRequest {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  method: 'cash' | 'bank';
  note: string | null;
  occurredAt: string;
  requestedBy: string | null;
  status: 'approved' | 'pending' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

/** Phiếu thu chi thu ngân lập trên máy bán hàng → chủ shop duyệt / từ chối; máy bán hàng nhận kết quả qua đồng bộ. */
export function CashReview({ pending, reviewed }: { pending: CashRequest[]; reviewed: CashRequest[] }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState<CashRequest | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, start] = useTransition();

  const review = (e: CashRequest, approve: boolean, note?: string) =>
    start(async () => {
      setBusyId(e.id);
      const r = await reviewCashEntry(e.id, approve, note);
      setBusyId(null);
      if (!r.ok) return void toast.error('Không thực hiện được', r.error);
      setRejecting(null);
      toast.success(approve ? 'Đã duyệt — phiếu tính vào sổ thu chi' : 'Đã từ chối phiếu', `${e.category} · ${formatVnd(e.amount)} ₫`);
    });

  return (
    <>
      <Card title={`Chờ duyệt (${pending.length})`} description="Chỉ tính vào sổ thu chi sau khi bạn duyệt. Máy bán hàng nhận kết quả trong vài giây." flush>
        {pending.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Không có phiếu nào chờ duyệt" description="Phiếu thu / chi thu ngân lập trên máy bán hàng sẽ hiện ở đây." />
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Khoản mục</th>
                  <th>Người lập</th>
                  <th className="num">Số tiền</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pending.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{dateTime.format(new Date(e.occurredAt))}</td>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <Badge tone={e.type === 'income' ? 'success' : 'danger'}>{e.type === 'income' ? 'Thu' : 'Chi'}</Badge>
                        <strong>{e.category}</strong>
                      </div>
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        {e.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                        {e.note ? ` · ${e.note}` : ''}
                      </div>
                    </td>
                    <td>{e.requestedBy ?? '—'}</td>
                    <td className={`num ${e.type === 'income' ? 'text-success' : 'text-danger'}`} style={{ fontWeight: 600 }}>
                      {e.type === 'income' ? '+' : '−'}
                      {formatVnd(e.amount)}
                    </td>
                    <td>
                      <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <Button size="sm" variant="success" icon={Check} loading={busyId === e.id} onClick={() => review(e, true)}>
                          Duyệt
                        </Button>
                        <Button size="sm" variant="danger-ghost" icon={X} disabled={busyId === e.id} onClick={() => setRejecting(e)}>
                          Từ chối
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {reviewed.length > 0 && (
        <Card title="Đã xử lý gần đây" flush>
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Khoản mục</th>
                  <th>Người lập</th>
                  <th className="num">Số tiền</th>
                  <th>Kết quả</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map((e) => (
                  <tr key={e.id}>
                    <td>
                      {e.type === 'income' ? 'Thu' : 'Chi'} · {e.category}
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        {dateTime.format(new Date(e.occurredAt))}
                      </div>
                    </td>
                    <td>{e.requestedBy ?? '—'}</td>
                    <td className="num">{formatVnd(e.amount)}</td>
                    <td>
                      <Badge tone={e.status === 'approved' ? 'success' : 'danger'}>{e.status === 'approved' ? 'Đã duyệt' : 'Từ chối'}</Badge>
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        {e.reviewedBy}
                        {e.reviewedAt ? ` · ${dateTime.format(new Date(e.reviewedAt))}` : ''}
                        {e.reviewNote ? ` · ${e.reviewNote}` : ''}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {rejecting && <RejectModal entry={rejecting} busy={busyId === rejecting.id} onClose={() => setRejecting(null)} onReject={(note) => review(rejecting, false, note)} />}
    </>
  );
}

function RejectModal({ entry, busy, onClose, onReject }: { entry: CashRequest; busy: boolean; onClose: () => void; onReject: (note: string) => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      title="Từ chối phiếu"
      subtitle={`${entry.type === 'income' ? 'Thu' : 'Chi'} · ${entry.category} · ${formatVnd(entry.amount)} ₫${entry.requestedBy ? ` · ${entry.requestedBy}` : ''}`}
      size="sm"
      onClose={onClose}
      onSubmit={() => (note.trim() ? onReject(note.trim()) : setError('Nhập lý do để thu ngân biết'))}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="danger" icon={X} loading={busy}>
            Từ chối
          </Button>
        </>
      }
    >
      <Field label="Lý do" required error={error ?? undefined}>
        <Textarea
          autoFocus
          rows={3}
          maxLength={200}
          placeholder="Sai số tiền, thiếu hoá đơn…"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setError(null);
          }}
        />
      </Field>
    </Modal>
  );
}
