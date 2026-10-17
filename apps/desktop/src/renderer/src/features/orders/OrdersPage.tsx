import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReceiptText, Search } from 'lucide-react';
import type { OrderStatus } from '@pos/shared-types';
import type { OrderListItem, OrderReturnStatus } from '@shared/ipc';
import { useDebouncedValue } from '@pos/ui';
import { useHotkeys } from '@pos/ui';
import { presetDays, presetRange, RANGE_PRESETS, type RangePreset } from '../../lib/dates';
import { formatDateTime, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAYMENT_METHOD_LABEL, RETURN_STATUS_LABEL, RETURN_STATUS_TONE } from '../../lib/format';
import { formatVnd } from '@pos/ui';
import { Alert, Badge, EmptyState, Input, Kbd, PageHeader, Pager, Row, RangeSelect, Select, Stat, TableWrap, usePagination } from '@pos/ui';
import { OrderDetailModal } from './OrderDetailModal';

interface Props {
  /** Mở trang với bộ lọc trạng thái có sẵn (vd từ banner "đơn chờ chuyển khoản"). */
  initialStatus?: OrderStatus | '';
  /** Gọi khi trạng thái đơn thay đổi (để cập nhật số đơn chờ trên menu). */
  onOrdersChanged: () => void;
}

export function OrdersPage({ initialStatus = '', onOrdersChanged }: Props) {
  const [preset, setPreset] = useState<RangePreset>(initialStatus === 'pending_payment' ? 'all' : 'today');
  const [custom, setCustom] = useState(presetDays('today'));
  // 'return:partial' / 'return:full' = lọc theo trạng thái trả hàng
  const [status, setStatus] = useState<OrderStatus | `return:${OrderReturnStatus}` | ''>(initialStatus);
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const q = useDebouncedValue(search.trim());
  const { pageItems, pagerProps } = usePagination(orders, `${preset}|${custom.from}|${custom.to}|${status}|${q}`);

  const reload = useCallback(async () => {
    try {
      const returnStatus = status.startsWith('return:') ? (status.slice(7) as OrderReturnStatus) : undefined;
      setOrders(
        await window.pos.orders.list({
          ...presetRange(preset, custom),
          status: returnStatus ? 'paid' : (status as OrderStatus) || undefined,
          returnStatus,
          search: q || undefined,
        }),
      );
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [preset, custom, status, q]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useHotkeys({ F2: () => searchRef.current?.focus() });

  const stats = useMemo(() => {
    const paid = orders.filter((o) => o.status === 'paid');
    return {
      paidCount: paid.length,
      revenue: paid.reduce((s, o) => s + o.total, 0),
      pending: orders.filter((o) => o.status === 'pending_payment').length,
    };
  }, [orders]);

  return (
    <div className="page">
      <PageHeader
        title="Đơn hàng"
        subtitle="Tra cứu đơn, xem chi tiết, xử lý đơn chờ chuyển khoản"
        actions={
          <Row>
            <Stat label="Đã thanh toán" value={stats.paidCount} />
            <Stat label="Doanh thu" value={`${formatVnd(stats.revenue)} ₫`} />
            {stats.pending > 0 && <Stat label="Chờ CK" value={<span className="text-warning">{stats.pending}</span>} />}
          </Row>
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
        <div style={{ flex: 1 }}>
          <Input
            ref={searchRef}
            icon={Search}
            right={<Kbd>F2</Kbd>}
            placeholder="Mã đơn, tên hoặc SĐT khách…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ width: 200 }}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="">Mọi trạng thái</option>
            {(['paid', 'pending_payment', 'cancelled'] as const).map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_LABEL[s]}
              </option>
            ))}
            {(['partial', 'full'] as const).map((s) => (
              <option key={s} value={`return:${s}`}>
                {RETURN_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
      </Row>

      {error && <Alert className="mb">{error}</Alert>}

      <TableWrap>
        {orders.length === 0 && loaded ? (
          <EmptyState icon={ReceiptText} title="Không có đơn hàng" description="Thử chọn khoảng thời gian khác hoặc bỏ bộ lọc." />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mã đơn</th>
                <th>Thời gian</th>
                <th>Khách hàng</th>
                <th className="num">SL</th>
                <th className="num">Tổng tiền</th>
                <th>Thanh toán</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((o) => (
                <tr key={o.id} className={o.status === 'cancelled' ? 'is-clickable is-dim' : 'is-clickable'} onClick={() => setOpenId(o.id)}>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {o.code}
                  </td>
                  <td className="nowrap">{formatDateTime(o.createdAt)}</td>
                  <td>
                    {o.customerName ?? <span className="muted">Khách lẻ</span>}
                    {o.customerPhone && <div className="cell-sub mono">{o.customerPhone}</div>}
                  </td>
                  <td className="num">{o.itemCount}</td>
                  <td className="num" style={{ fontWeight: 600 }}>
                    {formatVnd(o.total)}
                  </td>
                  <td className="muted">{o.paymentMethod ? PAYMENT_METHOD_LABEL[o.paymentMethod] : '—'}</td>
                  <td>
                    {o.returnStatus ? (
                      <Badge tone={RETURN_STATUS_TONE[o.returnStatus]}>{RETURN_STATUS_LABEL[o.returnStatus]}</Badge>
                    ) : (
                      <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pager {...pagerProps} />

      {openId && (
        <OrderDetailModal
          orderId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            void reload();
            onOrdersChanged();
          }}
        />
      )}
    </div>
  );
}
