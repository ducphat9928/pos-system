import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarDays } from 'lucide-react';
import type { PaymentMethod } from '@pos/shared-types';
import type { DayReport, ReportFilter, SalesReport } from '@shared/ipc';
import { Alert, Button, Card, EmptyState, PageHeader, RangeSelect, Select, Stat, TableWrap, formatVnd } from '@pos/ui';
import { useShopWords } from '../../hooks/useLicense';
import { presetDays, RANGE_PRESETS, ymd, type RangePreset } from '../../lib/dates';
import { formatDateTime, PAYMENT_METHOD_LABEL } from '../../lib/format';
import { OrderDetailModal } from '../orders/OrderDetailModal';
import { hourLabel, ReportFilterBar } from './ReportFilterBar';
import './reports.css';

type Preset = Exclude<RangePreset, 'all'>;
const PRESETS = RANGE_PRESETS.filter((p): p is { id: Preset; label: string } => p.id !== 'all');
const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const dayLabel = (d: string) => `${WEEKDAY[new Date(`${d}T00:00:00`).getDay()]} ${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
/** Phần trăm doanh thu của một món trên tổng các món. */
function pctOf(revenue: number, items: { revenue: number }[]): string {
  const total = items.reduce((s, i) => s + i.revenue, 0);
  return total > 0 ? `${Math.round((revenue / total) * 1000) / 10}%` : '—';
}
const pct = (profit: number, revenue: number) => (revenue > 0 ? `${Math.round((profit / revenue) * 100)}%` : '—');

/** Đủ các ngày trong khoảng (ngày không bán = 0) để biểu đồ liền mạch. */
function fillDays(r: SalesReport) {
  const map = new Map(r.days.map((d) => [d.day, d]));
  const out: SalesReport['days'] = [];
  for (let d = new Date(`${r.from}T00:00:00`); ymd(d) <= r.to; d.setDate(d.getDate() + 1)) {
    out.push(map.get(ymd(d)) ?? { day: ymd(d), orders: 0, revenue: 0, refunds: 0, cost: 0, profit: 0 });
  }
  return out;
}

/** Doanh thu, lãi gộp theo khoảng ngày + xem đã bán gì theo từng ngày (dữ liệu trên máy, gồm máy khác đã đồng bộ). */
export function ReportsPage() {
  const { item } = useShopWords();
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState(presetDays('7d'));
  const [report, setReport] = useState<SalesReport | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [detail, setDetail] = useState<DayReport | null>(null);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReportFilter>({});
  const [productName, setProductName] = useState<string | null>(null);
  const [itemSort, setItemSort] = useState<'revenue' | 'qty' | 'profit'>('revenue');

  const load = useCallback(async () => {
    try {
      const r = await window.pos.reports.sales(range.from, range.to, filter);
      setReport(r);
      setError(null);
      // Khoảng 1 ngày: mở luôn chi tiết ngày đó
      setDay((d) => (range.from === range.to ? range.from : d && d >= range.from && d <= range.to ? d : null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [range, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!day) return setDetail(null);
    void window.pos.reports.day(day, filter).then(setDetail, (e: Error) => setError(e.message));
  }, [day, report, filter]);

  const choose = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetDays(p));
  };

  const days = report ? fillDays(report) : [];
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const sellingDays = days.filter((d) => d.orders > 0).reverse();
  const methodTotal = report?.methods.reduce((s, m) => s + m.amount, 0) ?? 0;
  const byItem = !!(report?.filter.productId || report?.filter.categoryId);
  const hourly = useMemo(() => {
    const map = new Map(report?.hours.map((h) => [h.hour, h]) ?? []);
    return Array.from({ length: 24 }, (_, hour) => map.get(hour) ?? { hour, orders: 0, revenue: 0, qty: 0 });
  }, [report]);
  const maxHour = Math.max(1, ...hourly.map((h) => h.revenue));
  const items = useMemo(() => [...(report?.items ?? [])].sort((a, b) => b[itemSort] - a[itemSort]), [report, itemSort]);
  const filterNote = [
    report && (report.filter.hourFrom !== 0 || report.filter.hourTo !== 24) && `khung ${hourLabel(report.filter)}`,
    report?.filter.productId && `${item} ${productName ?? ''}`,
    byItem && !report?.filter.productId && 'danh mục đã chọn',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="page reports">
      <PageHeader
        title="Báo cáo"
        subtitle={`${dayLabel(range.from)} → ${dayLabel(range.to)}${filterNote ? ` · ${filterNote}` : ''} · đơn đã thanh toán, gồm đơn của máy khác đã đồng bộ`}
      />

      <RangeSelect
        className="reports__range"
        value={preset}
        options={PRESETS}
        customId="custom"
        from={range.from}
        to={range.to}
        onChange={choose}
        onCustom={(from, to) => setRange({ from, to })}
      />

      <ReportFilterBar value={filter} onChange={setFilter} productName={productName} onProductName={setProductName} />

      {error && <Alert className="mb">{error}</Alert>}
      {byItem && (
        <Alert tone="info" className="mb">
          Đang lọc theo {item}: doanh thu tính theo thành tiền từng dòng (chưa chia giảm giá cả đơn), số đơn = số đơn có {item} đó.
        </Alert>
      )}

      {report && (
        <>
          <div className="reports__stats">
            <Stat label="Doanh thu" value={`${formatVnd(report.revenue)} ₫`} />
            <Stat label={`Lãi gộp · ${pct(report.profit, report.revenue)}`} value={<span className={report.profit < 0 ? 'text-danger' : 'text-success'}>{formatVnd(report.profit)} ₫</span>} />
            <Stat label="Số đơn" value={report.orders.toLocaleString('vi-VN')} />
            {byItem ? (
              <Stat label="Số lượng bán" value={report.qty.toLocaleString('vi-VN')} />
            ) : (
              <Stat label="Trung bình / đơn" value={`${formatVnd(report.orders ? Math.round(report.revenue / report.orders) : 0)} ₫`} />
            )}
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

              <Card title="Theo giờ" description="Doanh thu theo giờ trong ngày (cộng dồn cả khoảng) — xem giờ cao điểm" className="mb">
                <div className="bars bars--hours" role="img" aria-label="Biểu đồ doanh thu theo giờ">
                  {hourly.map((h) => (
                    <div key={h.hour} className="bars__col" title={`${h.hour}h–${h.hour + 1}h: ${formatVnd(h.revenue)} ₫ · ${h.orders} đơn · ${h.qty} ${item}`}>
                      <div className="bars__bar" style={{ height: `${(h.revenue / maxHour) * 100}%`, opacity: h.revenue ? undefined : 0.25 }} />
                      <span className="bars__label">{h.hour}h</span>
                    </div>
                  ))}
                </div>
              </Card>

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
                {report.methods.length > 0 && (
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
                )}
              </div>

              <Card
                className="reports__items"
                title={`Theo ${item}`}
                description={`Bấm một ${item} để xem riêng ${item} đó (theo ngày, theo giờ)`}
                actions={
                  <Select value={itemSort} onChange={(e) => setItemSort(e.target.value as typeof itemSort)} aria-label="Sắp xếp">
                    <option value="revenue">Doanh thu cao</option>
                    <option value="qty">Bán nhiều</option>
                    <option value="profit">Lãi nhiều</option>
                  </Select>
                }
              >
                <TableWrap maxHeight={420}>
                  <table className="ui-table ui-table--compact">
                    <thead>
                      <tr>
                        <th>Món</th>
                        <th className="num">SL</th>
                        <th className="num">Doanh thu</th>
                        <th className="num">Giá vốn</th>
                        <th className="num">Lãi</th>
                        <th className="num">% doanh thu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr
                          key={i.productId + i.name}
                          className={i.productId === filter.productId ? 'is-clickable reports__row--active' : 'is-clickable'}
                          onClick={() => {
                            setFilter((f) => ({ ...f, productId: i.productId, categoryId: null }));
                            setProductName(i.name);
                          }}
                        >
                          <td>{i.name}</td>
                          <td className="num">{i.qty}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatVnd(i.revenue)}
                          </td>
                          <td className="num muted">{formatVnd(i.cost)}</td>
                          <td className={`num ${i.profit < 0 ? 'text-danger' : ''}`}>{formatVnd(i.profit)}</td>
                          <td className="num muted">{pctOf(i.revenue, items)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </Card>
            </>
          )}
        </>
      )}

      {openOrder && <OrderDetailModal orderId={openOrder} onClose={() => setOpenOrder(null)} onChanged={() => void load()} />}
    </div>
  );
}
