import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Search, Ticket, TicketPlus } from 'lucide-react';
import type { Voucher, VoucherStatus } from '@shared/ipc';
import { VOUCHER_STATUS_LABEL, voucherLabel } from '@shared/vouchers';
import { Alert, Badge, Button, EmptyState, IconButton, Input, Kbd, PageHeader, Pager, Row, TableWrap, Tabs, useDebouncedValue, usePagination, useHotkeys, useToast, type Tone } from '@pos/ui';
import { IssueVoucherModal, VoucherEditModal } from './VoucherModals';
import './vouchers.css';

const STATUS_TONE: Record<VoucherStatus, Tone> = {
  active: 'success',
  scheduled: 'primary',
  expired: 'neutral',
  used_up: 'neutral',
  disabled: 'warning',
};

type Filter = VoucherStatus | 'all';
const FILTERS: Filter[] = ['active', 'scheduled', 'used_up', 'expired', 'disabled', 'all'];

const day = (d: string | null) => (d ? d.split('-').reverse().join('/') : null);

/** Voucher / mã giảm giá: phát hành, theo dõi lượt dùng, in phiếu. */
export function VouchersPage({ active }: { active: boolean }) {
  const toast = useToast();
  const [list, setList] = useState<Voucher[]>([]);
  const [filter, setFilter] = useState<Filter>('active');
  const [search, setSearch] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [editing, setEditing] = useState<Voucher | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [printing, setPrinting] = useState(false);
  const q = useDebouncedValue(search.trim());
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setList(await window.pos.vouchers.list({ search: q, status: 'all', limit: 5000 }));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [q]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  useHotkeys({ F2: () => searchRef.current?.focus(), F3: () => setIssuing(true) }, { enabled: active });

  const counts = useMemo(() => {
    const c = Object.fromEntries(FILTERS.map((f) => [f, 0])) as Record<Filter, number>;
    for (const v of list) c[v.status]++;
    c.all = list.length;
    return c;
  }, [list]);
  const shown = filter === 'all' ? list : list.filter((v) => v.status === filter);
  const { pageItems, pagerProps } = usePagination(shown, `${filter}|${q}`);

  const print = async (vouchers: Voucher[]) => {
    setPrinting(true);
    try {
      const n = await window.pos.printer.printVouchers(vouchers.slice(0, 200).map((v) => v.id));
      toast.success(`Đã gửi in ${n} phiếu`);
    } catch (e) {
      toast.error('Không in được', (e as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="page vouchers">
      <PageHeader
        title="Voucher"
        subtitle="Mã giảm giá: một mã chung, nhiều mã in phát tay, hoặc tặng riêng khách hàng"
        actions={
          <Button variant="primary" icon={TicketPlus} shortcut="F3" onClick={() => setIssuing(true)}>
            Phát hành voucher
          </Button>
        }
      />
      {error && <Alert className="mb">{error}</Alert>}

      <Row className="mb">
        <div style={{ flex: 1 }}>
          <Input ref={searchRef} icon={Search} right={<Kbd>F2</Kbd>} placeholder="Tìm mã, tên chương trình, khách…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {shown.length > 0 && (
          <Button icon={Printer} loading={printing} onClick={() => void print(shown)} title="In phiếu các voucher đang hiện (tối đa 200)">
            In {Math.min(shown.length, 200)} phiếu
          </Button>
        )}
      </Row>

      <Tabs value={filter} onChange={setFilter} items={FILTERS.map((f) => ({ id: f, label: f === 'all' ? 'Tất cả' : VOUCHER_STATUS_LABEL[f], count: counts[f] }))} />

      <TableWrap className="vouchers__table">
        {shown.length === 0 && loaded ? (
          <EmptyState
            icon={Ticket}
            title={list.length ? 'Không có voucher ở mục này' : 'Chưa có voucher nào'}
            description={list.length ? undefined : 'Phát hành mã giảm giá cho khai trương, ngày lễ, hoặc tặng khách thân thiết.'}
            action={
              !list.length ? (
                <Button variant="primary" icon={TicketPlus} onClick={() => setIssuing(true)}>
                  Phát hành voucher
                </Button>
              ) : undefined
            }
          />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Mức giảm</th>
                <th>Thời hạn</th>
                <th className="num">Đã dùng</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageItems.map((v) => (
                <tr key={v.id} className="is-clickable" onClick={() => setEditing(v)}>
                  <td>
                    <div className="mono" style={{ fontWeight: 600 }}>
                      {v.code}
                    </div>
                    <div className="cell-sub">
                      {v.name}
                      {v.customerName && ` · dành cho ${v.customerName}`}
                    </div>
                  </td>
                  <td>{voucherLabel(v)}</td>
                  <td className="nowrap muted">
                    {v.startsOn || v.endsOn ? `${day(v.startsOn) ?? 'Ngay'} → ${day(v.endsOn) ?? 'không hạn'}` : 'Không hạn'}
                  </td>
                  <td className="num">
                    {v.usedCount}
                    {v.usageLimit ? ` / ${v.usageLimit}` : ''}
                  </td>
                  <td>
                    <Badge tone={STATUS_TONE[v.status]}>{VOUCHER_STATUS_LABEL[v.status]}</Badge>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <IconButton size="sm" icon={Printer} label="In phiếu" onClick={() => void print([v])} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pager {...pagerProps} />

      {issuing && (
        <IssueVoucherModal
          onClose={() => setIssuing(false)}
          onIssued={() => {
            setFilter('all');
            void load();
          }}
        />
      )}
      {editing && <VoucherEditModal voucher={editing} onClose={() => setEditing(null)} onChanged={() => void load()} />}
    </div>
  );
}
