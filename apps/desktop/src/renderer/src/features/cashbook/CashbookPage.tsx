import { useCallback, useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, BookOpen, Trash2 } from 'lucide-react';
import type { CashEntry, CashEntryType } from '@pos/shared-types';
import type { CashbookSummary } from '@shared/ipc';
import { useHotkeys } from '@pos/ui';
import { presetDays, presetRange, RANGE_PRESETS, type RangePreset } from '../../lib/dates';
import { formatDateTime } from '../../lib/format';
import { formatVnd } from '@pos/ui';
import { Alert, Badge, Button, EmptyState, IconButton, PageHeader, RangeSelect, Row, Select, TableWrap, useToast } from '@pos/ui';
import { CashEntryModal } from './CashEntryModal';
import './cashbook.css';

export function CashbookPage() {
  const toast = useToast();
  const [preset, setPreset] = useState<RangePreset>('today');
  const [custom, setCustom] = useState(presetDays('today'));
  const [type, setType] = useState<CashEntryType | ''>('');
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [summary, setSummary] = useState<CashbookSummary | null>(null);
  const [creating, setCreating] = useState<CashEntryType | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    const range = presetRange(preset, custom);
    try {
      const [list, sum] = await Promise.all([
        window.pos.cashbook.list({ ...range, type: type || undefined }),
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
  }, [preset, custom, type]);

  useEffect(() => {
    void reload();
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

  return (
    <div className="page">
      <PageHeader
        title="Sổ thu chi"
        subtitle="Tiền bán hàng tự cộng vào sổ · lập phiếu cho các khoản thu chi khác"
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
        <div style={{ width: 180 }}>
          <Select value={type} onChange={(e) => setType(e.target.value as CashEntryType | '')}>
            <option value="">Tất cả phiếu</option>
            <option value="income">Phiếu thu</option>
            <option value="expense">Phiếu chi</option>
          </Select>
        </div>
      </Row>

      <TableWrap>
        {entries.length === 0 && loaded ? (
          <EmptyState
            icon={BookOpen}
            title="Chưa có phiếu thu chi trong kỳ"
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
                <th className="num">Số tiền</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{formatDateTime(e.occurredAt)}</td>
                  <td>
                    <Badge tone={e.type === 'income' ? 'success' : 'danger'}>{e.type === 'income' ? 'Thu' : 'Chi'}</Badge>
                  </td>
                  <td style={{ fontWeight: 500 }}>{e.category}</td>
                  <td className="muted">{e.note}</td>
                  <td className="muted">{e.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</td>
                  <td className={`num ${e.type === 'income' ? 'text-success' : 'text-danger'}`} style={{ fontWeight: 600 }}>
                    {e.type === 'income' ? '+' : '−'}
                    {formatVnd(e.amount)}
                  </td>
                  <td className="cell-actions">
                    {confirmDelete === e.id ? (
                      <Button size="sm" variant="danger" onClick={() => void remove(e.id)} onBlur={() => setConfirmDelete(null)} autoFocus>
                        Xác nhận xoá
                      </Button>
                    ) : (
                      <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá phiếu" onClick={() => setConfirmDelete(e.id)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>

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
    </div>
  );
}
