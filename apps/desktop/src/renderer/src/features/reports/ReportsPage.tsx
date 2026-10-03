import { useCallback, useEffect, useState } from 'react';
import { BarChart3, CalendarDays } from 'lucide-react';
import type { PaymentMethod } from '@pos/shared-types';
import type { DayReport, SalesReport } from '@shared/ipc';
import { Alert, Button, Card, EmptyState, Input, PageHeader, Segmented, Stat, TableWrap, formatVnd } from '@pos/ui';
import { formatDateTime, PAYMENT_METHOD_LABEL } from '../../lib/format';
import { OrderDetailModal } from '../orders/OrderDetailModal';
import './reports.css';

type Preset = 'today' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày' },
  { id: '30d', label: '30 ngày' },
  { id: 'month', label: 'Tháng này' },
  { id: 'lastMonth', label: 'Tháng trước' },
  { id: 'custom', label: 'Tuỳ chọn' },
];
const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** YYYY-MM-DD theo giờ máy. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayLabel = (d: string) => `${WEEKDAY[new Date(`${d}T00:00:00`).getDay()]} ${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const pct = (profit: number, revenue: number) => (revenue > 0 ? `${Math.round((profit / revenue) * 100)}%` : '—');

function presetRange(p: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const back = (n: number) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  if (p === 'today') return { from: back(0), to: back(0) };
  if (p === '7d') return { from: back(6), to: back(0) };
  if (p === '30d') return { from: back(29), to: back(0) };
  if (p === 'month') return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: back(0) };
  return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
}

/** Đủ các ngày trong khoảng (ngày không bán = 0) để biểu đồ liền mạch. */
function fillDays(r: SalesReport) {
  const map = new Map(r.days.map((d) => [d.day, d]));
  const out: SalesReport['days'] = [];
  for (let d = new Date(`${r.from}T00:00:00`); ymd(d) <= r.to; d.setDate(d.getDate() + 1)) {
    out.push(map.get(ymd(d)) ?? { day: ymd(d), orders: 0, revenue: 0, cost: 0, profit: 0 });
  }
  return out;
}

/** Doanh thu, lãi gộp theo khoảng ngày + xem đã bán gì theo từng ngày (dữ liệu trên máy, gồm máy khác đã đồng bộ). */
export function ReportsPage() {
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState(presetRange('7d'));
  const [custom, setCustom] = useState(range);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [detail, setDetail] = useState<DayReport | null>(null);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await window.pos.reports.sales(range.from, range.to);
      setReport(r);
      setError(null);
      // Khoảng 1 ngày: mở luôn chi tiết ngày đó
      setDay((d) => (range.from === range.to ? range.from : d && d >= range.from && d <= range.to ? d : null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!day) return setDetail(null);
    void window.pos.reports.day(day).then(setDetail, (e: Error) => setError(e.message));
  }, [day, report]);

  const choose = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  };

  const days = report ? fillDays(report) : [];
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const sellingDays = days.filter((d) => d.orders > 0).reverse();
  const methodTotal = report?.methods.reduce((s, m) => s + m.amount, 0) ?? 0;

  return (
    <div className="page reports">
      <PageHeader title="Báo cáo" subtitle={`${dayLabel(range.from)} → ${dayLabel(range.to)} · đơn đã thanh toán, gồm đơn của máy khác đã đồng bộ`} />

      <div className="reports__range">
        <Segmented value={preset} onChange={choose} items={PRESETS} />
        {preset === 'custom' && (
          <form
            className="reports__custom"
            onSubmit={(e) => {
              e.preventDefault();
              setRange(custom);
            }}
          >
            <Input type="date" aria-label="Từ ngày" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <span className="muted">→</span>
            <Input type="date" aria-label="Đến ngày" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            <Button type="submit" variant="primary" disabled={!custom.from || !custom.to || custom.from > custom.to}>
              Xem
            </Button>
          </form>
        )}
      </div>

      {error && <Alert className="mb">{error}</Alert>}

      {report && (
        <>
          <div className="reports__stats">
            <Stat label="Doanh thu" value={`${formatVnd(report.revenue)} ₫`} />
            <Stat label={`Lãi gộp · ${pct(report.profit, report.revenue)}`} value={<span className={report.profit < 0 ? 'text-danger' : 'text-success'}>{formatVnd(report.profit)} ₫</span>} />
            <Stat label="Số đơn" value={report.orders.toLocaleString('vi-VN')} />
            <Stat label="Trung bình / đơn" value={`${formatVnd(report.orders ? Math.round(report.revenue / report.orders) : 0)} ₫`} />
          </div>

          {report.orders === 0 ? (
            <EmptyState icon={BarChart3} title="Chưa có đơn đã thanh toán trong khoảng này" />
          ) : (
            <>
              {days.length > 1 && (
                <Card title="Theo ngày" description="Bấm cột để xem ngày đó đã bán gì" className="mb">
                  <div className="bars" role="img" aria-label="Biểu đồ doanh thu theo ngày">
                    {days.map((d) => (
                      <button
                        key={d.day}
                        type="button"
                        className={d.day === day ? 'bars__col bars__col--active' : 'bars__col'}
                        title={`${dayLabel(d.day)}: ${formatVnd(d.revenue)} ₫ · ${d.orders} đơn · lãi ${formatVnd(d.profit)} ₫`}
                        onClick={() => setDay(d.day)}
                      >
                        <div className="bars__bar" style={{ height: `${(d.revenue / max) * 100}%` }} />
                        {days.length <= 31 && (
                          <span className="bars__label">
                            {d.day.slice(8)}/{d.day.slice(5, 7)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </Card>
              )}

              {detail && (
                <Card
                  className="mb"
                  title={
                    <span className="row">
                      <CalendarDays size={17} /> Đã bán ngày {dayLabel(detail.date)}
                    </span>
                  }
                  description={`${detail.orderCount} đơn · doanh thu ${formatVnd(detail.revenue)} ₫ · lãi gộp ${formatVnd(detail.profit)} ₫ (${pct(detail.profit, detail.revenue)})`}
                  actions={
                    days.length > 1 ? (
                      <Button size="sm" variant="ghost" onClick={() => setDay(null)}>
                        Đóng
                      </Button>
                    ) : undefined
                  }
                >
                  {detail.orderCount === 0 ? (
                    <p className="muted">Ngày này không có đơn đã thanh toán.</p>
                  ) : (
                    <div className="reports__day">
                      <TableWrap maxHeight={360}>
                        <table className="ui-table ui-table--compact">
                          <thead>
                            <tr>
                              <th>Mặt hàng</th>
                              <th className="num">SL</th>
                              <th className="num">Doanh thu</th>
                              <th className="num">Lãi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.items.map((i) => (
                              <tr key={i.productId + i.name}>
                                <td>{i.name}</td>
                                <td className="num">{i.qty}</td>
                                <td className="num" style={{ fontWeight: 600 }}>
                                  {formatVnd(i.revenue)}
                                </td>
                                <td className={`num ${i.profit < 0 ? 'text-danger' : ''}`}>{formatVnd(i.profit)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableWrap>
                      <TableWrap maxHeight={360}>
                        <table className="ui-table ui-table--compact">
                          <thead>
                            <tr>
                              <th>Giờ</th>
                              <th>Đơn</th>
                              <th>Thanh toán</th>
                              <th className="num">Tổng</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.orders.map((o) => (
                              <tr key={o.id} className="is-clickable" onClick={() => setOpenOrder(o.id)}>
                                <td className="nowrap">{formatDateTime(o.createdAt).split(' ')[0]}</td>
                                <td>
                                  <span className="mono">{o.code}</span>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    {o.customerName ?? 'Khách lẻ'} · {o.itemCount} mặt hàng
                                  </div>
                                </td>
                                <td>{o.method ? PAYMENT_METHOD_LABEL[o.method as PaymentMethod] ?? o.method : '—'}</td>
                                <td className="num" style={{ fontWeight: 600 }}>
                                  {formatVnd(o.total)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableWrap>
                    </div>
                  )}
                  {detail.items.length > 0 && <p className="muted reports__note">Doanh thu mặt hàng tính theo dòng, chưa trừ giảm giá cả đơn.</p>}
                </Card>
              )}

              <div className="reports__grid">
                {sellingDays.length > 1 && (
                  <Card title="Từng ngày">
                    <TableWrap maxHeight={420}>
                      <table className="ui-table ui-table--compact">
                        <thead>
                          <tr>
                            <th>Ngày</th>
                            <th className="num">Đơn</th>
                            <th className="num">Doanh thu</th>
                            <th className="num">Lãi gộp</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sellingDays.map((d) => (
                            <tr key={d.day} className={d.day === day ? 'is-clickable reports__row--active' : 'is-clickable'} onClick={() => setDay(d.day)}>
                              <td className="nowrap">{dayLabel(d.day)}</td>
                              <td className="num">{d.orders}</td>
                              <td className="num" style={{ fontWeight: 600 }}>
                                {formatVnd(d.revenue)}
                              </td>
                              <td className="num">{formatVnd(d.profit)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  </Card>
                )}
                <Card title="Bán chạy">
                  <ul className="reports__list">
                    {report.topProducts.map((p) => (
                      <li key={p.name}>
                        <span>{p.name}</span>
                        <span className="muted">× {p.qty}</span>
                        <b>{formatVnd(p.revenue)}</b>
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card title="Thanh toán">
                  <ul className="reports__list">
                    {report.methods.map((m) => (
                      <li key={m.method}>
                        <span>{PAYMENT_METHOD_LABEL[m.method as PaymentMethod] ?? m.method}</span>
                        <span className="muted">{Math.round((m.amount / methodTotal) * 100)}%</span>
                        <b>{formatVnd(m.amount)}</b>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {openOrder && <OrderDetailModal orderId={openOrder} onClose={() => setOpenOrder(null)} onChanged={() => void load()} />}
    </div>
  );
}
