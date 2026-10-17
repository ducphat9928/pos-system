import { useCallback, useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, BookOpen, Check, Clock, Trash2, X } from 'lucide-react';
import type { CashEntry, CashEntryStatus, CashEntryType } from '@pos/shared-types';
import type { CashbookSummary } from '@shared/ipc';
import { useHotkeys } from '@pos/ui';
import { presetDays, presetRange, RANGE_PRESETS, type RangePreset } from '../../lib/dates';
import { formatDateTime } from '../../lib/format';
import { formatVnd } from '@pos/ui';
import { Alert, Badge, Button, EmptyState, Field, IconButton, Modal, PageHeader, Pager, RangeSelect, Row, Select, TableWrap, Textarea, usePagination, useToast } from '@pos/ui';
import { useIsOwner } from '../../hooks/useLicense';
import { CashEntryModal } from './CashEntryModal';
import './cashbook.css';

/** Phiếu thu ngân lập đồng bộ về / được duyệt ở máy khác → đọc lại định kỳ khi đang mở trang. */
const RELOAD_MS = 30_000;

export function CashbookPage() {
  const toast = useToast();
  const isOwner = useIsOwner();
  const [preset, setPreset] = useState<RangePreset>('today');
  const [custom, setCustom] = useState(presetDays('today'));
  const [type, setType] = useState<CashEntryType | ''>('');
  const [status, setStatus] = useState<CashEntryStatus | ''>('');
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [summary, setSummary] = useState<CashbookSummary | null>(null);
  const [creating, setCreating] = useState<CashEntryType | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<CashEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { pageItems, pagerProps } = usePagination(entries, `${preset}|${custom.from}|${custom.to}|${type}|${status}`);

  const reload = useCallback(async () => {
    const range = presetRange(preset, custom);
    try {
      const [list, sum] = await Promise.all([
        window.pos.cashbook.list({ ...range, type: type || undefined, status: status || undefined }),
        window.pos.cashbook.summary(range.from, range.to),
      ]);
      setEntries(list);
      setSummary(sum);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [preset, custom, type, status]);

  useEffect(() => {
    void reload();
    const t = setInterval(() => void reload(), RELOAD_MS);
    return () => clearInterval(t);
  }, [reload]);

  useHotkeys({ F6: () => setCreating('income'), F7: () => setCreating('expense') });

  const remove = async (id: string) => {
    try {
      await window.pos.cashbook.remove(id);
      toast.success('Đã xoá phiếu');
      setConfirmDelete(null);
      void reload();
    } catch (e) {
      toast.error('Không xoá được phiếu', (e as Error).message);
    }
  };

  const review = async (e: CashEntry, approve: boolean, note?: string) => {
    try {
      await window.pos.cashbook.review(e.id, approve, note);
      toast.success(approve ? 'Đã duyệt — phiếu đã tính vào sổ' : 'Đã từ chối phiếu', `${e.category} · ${formatVnd(e.amount)} ₫`);
      setRejecting(null);
      void reload();
    } catch (err) {
      toast.error('Không thực hiện được', (err as Error).message);
    }
  };

  const showPending = () => {
    setPreset('all');
    setStatus('pending');
  };

  return (
    <div className="page">
      <PageHeader
        title="Sổ thu chi"
        subtitle={
          isOwner
            ? 'Tiền bán hàng tự cộng vào sổ · lập phiếu cho các khoản thu chi khác'
            : 'Tiền bán hàng tự cộng vào sổ · phiếu thu chi bạn lập cần chủ cửa hàng duyệt mới tính vào sổ'
        }
        actions={
          <>
            <Button variant="success" icon={ArrowDownCircle} shortcut="F6" onClick={() => setCreating('income')}>
              Phiếu thu
            </Button>
            <Button variant="danger" icon={ArrowUpCircle} shortcut="F7" onClick={() => setCreating('expense')}>
              Phiếu chi
            </Button>
          </>
        }
      />

      {!!summary?.pending && status !== 'pending' && (
        <Alert tone="warning" className="mb">
          <div className="row" style={{ gap: 12, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>
              {isOwner
                ? `Có ${summary.pending} phiếu thu chi của thu ngân đang chờ bạn duyệt — chưa tính vào sổ.`
                : `${summary.pending} phiếu đang chờ chủ cửa hàng duyệt — chưa tính vào sổ.`}
            </span>
            <Button size="sm" icon={Clock} onClick={showPending}>
              Xem phiếu chờ duyệt
            </Button>
          </div>
        </Alert>
      )}

      <Row className="mb" gap={12}>
        <RangeSelect
          value={preset}
          options={RANGE_PRESETS}
          customId="custom"
          from={custom.from}
          to={custom.to}
          onChange={setPreset}
          onCustom={(from, to) => setCustom({ from, to })}
        />
      </Row>

      {summary && (
        <div className="cash-summary mb">
          <div className="cash-card">
            <span>Bán hàng · tiền mặt</span>
            <b className="text-success">+{formatVnd(summary.salesCash)}</b>
          </div>
          <div className="cash-card">
            <span>Bán hàng · chuyển khoản</span>
            <b className="text-success">+{formatVnd(summary.salesTransfer)}</b>
          </div>
          <div className="cash-card">
            <span>Thu khác</span>
            <b className="text-success">+{formatVnd(summary.otherIncome)}</b>
          </div>
          <div className="cash-card">
            <span>Chi</span>
            <b className="text-danger">−{formatVnd(summary.expense)}</b>
          </div>
          <div className="cash-card cash-card--total">
            <span>Chênh lệch thu − chi</span>
            <b>{formatVnd(summary.net)} ₫</b>
            <small>Riêng tiền mặt: {formatVnd(summary.cashNet)} ₫</small>
          </div>
        </div>
      )}

      {error && <Alert className="mb">{error}</Alert>}

      <Row className="mb" style={{ justifyContent: 'space-between' }}>
        <h3 className="section-title">Phiếu thu chi khác</h3>
        <Row gap={8}>
          <div style={{ width: 170 }}>
            <Select value={status} onChange={(e) => setStatus(e.target.value as CashEntryStatus | '')}>
              <option value="">Mọi trạng thái</option>
              <option value="pending">Chờ duyệt</option>
              <option value="approved">Đã duyệt</option>
              <option value="rejected">Bị từ chối</option>
            </Select>
          </div>
          <div style={{ width: 160 }}>
            <Select value={type} onChange={(e) => setType(e.target.value as CashEntryType | '')}>
              <option value="">Tất cả phiếu</option>
              <option value="income">Phiếu thu</option>
              <option value="expense">Phiếu chi</option>
            </Select>
          </div>
        </Row>
      </Row>

      <TableWrap>
        {entries.length === 0 && loaded ? (
          <EmptyState
            icon={BookOpen}
            title={status === 'pending' ? 'Không có phiếu nào chờ duyệt' : 'Chưa có phiếu thu chi trong kỳ'}
            description="Tiền bán hàng đã được tính ở các ô phía trên. Lập phiếu cho tiền điện, mặt bằng, thu sửa chữa…"
          />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Loại</th>
                <th>Khoản mục</th>
                <th>Ghi chú</th>
                <th>Hình thức</th>
                <th>Trạng thái</th>
                <th className="num">Số tiền</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageItems.map((e) => (
                <tr key={e.id} className={e.status === 'rejected' ? 'cash-row--rejected' : undefined}>
                  <td className="nowrap">{formatDateTime(e.occurredAt)}</td>
                  <td>
                    <Badge tone={e.type === 'income' ? 'success' : 'danger'}>{e.type === 'income' ? 'Thu' : 'Chi'}</Badge>
                  </td>
                  <td style={{ fontWeight: 500 }}>
                    {e.category}
                    {e.requestedBy && <div className="muted cash-sub">Lập bởi {e.requestedBy}</div>}
                  </td>
                  <td className="muted">{e.note}</td>
                  <td className="muted">{e.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</td>
                  <td>
                    <StatusCell entry={e} />
                  </td>
                  <td className={`num ${e.type === 'income' ? 'text-success' : 'text-danger'}`} style={{ fontWeight: 600 }}>
                    {e.type === 'income' ? '+' : '−'}
                    {formatVnd(e.amount)}
                  </td>
                  <td className="cell-actions">
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      {isOwner && e.status === 'pending' && (
                        <>
                          <Button size="sm" variant="success" icon={Check} onClick={() => void review(e, true)}>
                            Duyệt
                          </Button>
                          <Button size="sm" variant="danger-ghost" icon={X} onClick={() => setRejecting(e)}>
                            Từ chối
                          </Button>
                        </>
                      )}
                      {(isOwner || e.status !== 'approved') &&
                        (confirmDelete === e.id ? (
                          <Button size="sm" variant="danger" onClick={() => void remove(e.id)} onBlur={() => setConfirmDelete(null)} autoFocus>
                            Xác nhận xoá
                          </Button>
                        ) : (
                          <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá phiếu" onClick={() => setConfirmDelete(e.id)} />
                        ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pager {...pagerProps} />

      {creating && (
        <CashEntryModal
          type={creating}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            void reload();
          }}
        />
      )}
      {rejecting && <RejectModal entry={rejecting} onClose={() => setRejecting(null)} onReject={(note) => review(rejecting, false, note)} />}
    </div>
  );
}

function StatusCell({ entry: e }: { entry: CashEntry }) {
  if (e.status === 'pending') return <Badge tone="warning">Chờ duyệt</Badge>;
  if (e.status === 'rejected')
    return (
      <div>
        <Badge tone="danger">Từ chối</Badge>
        {e.reviewNote && <div className="muted cash-sub">{e.reviewNote}</div>}
      </div>
    );
  return (
    <div>
      <Badge tone="success">Đã duyệt</Badge>
      {e.reviewedBy && <div className="muted cash-sub">{e.reviewedBy}</div>}
    </div>
  );
}

function RejectModal({ entry, onClose, onReject }: { entry: CashEntry; onClose: () => void; onReject: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!note.trim()) return setError('Nhập lý do để thu ngân biết');
    setBusy(true);
    await onReject(note.trim());
    setBusy(false);
  };
  return (
    <Modal
      title="Từ chối phiếu"
      subtitle={`${entry.type === 'income' ? 'Thu' : 'Chi'} · ${entry.category} · ${formatVnd(entry.amount)} ₫${entry.requestedBy ? ` · ${entry.requestedBy}` : ''}`}
      size="sm"
      onClose={onClose}
      onSubmit={() => void submit()}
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
