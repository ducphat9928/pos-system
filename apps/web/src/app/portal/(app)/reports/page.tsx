import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Badge, Card, PageHeader, Stat, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { portalBackend } from '@/lib/portal';
import { RangePicker, type RangeKey } from './RangePicker';

export const metadata: Metadata = { title: 'Doanh thu' };

interface Report {
  from: string;
  to: string;
  revenue: number;
  /** Tiền hoàn trả hàng trong khoảng (đã trừ vào revenue). */
  refunds?: number;
  orders: number;
  days: { day: string; orders: number; revenue: number }[];
  topProducts: { name: string; qty: number; revenue: number }[];
  methods: { method: string; amount: number }[];
}

interface DayReport {
  date: string;
  revenue: number;
  orderCount: number;
  items: { name: string; qty: number; revenue: number }[];
  orders: { id: string; code: string; createdAt: string; total: number; itemCount: number; method: string | null }[];
}

const METHOD: Record<string, string> = { cash: 'Tiền mặt', vietqr: 'Chuyển khoản', card: 'Thẻ' };
const time = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** Ngày hôm nay theo giờ Việt Nam. */
function vnToday(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** YYYY-MM-DD → "T5 01/10/2026" */
const dayLabel = (d: string) => `${WEEKDAY[new Date(`${d}T00:00:00`).getDay()]} ${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function rangeOf(key: RangeKey): { from: string; to: string } {
  const today = vnToday();
  const back = (n: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return ymd(d);
  };
  if (key === 'today') return { from: ymd(today), to: ymd(today) };
  if (key === '30d') return { from: back(29), to: ymd(today) };
  if (key === 'month') return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
  if (key === 'lastMonth') return { from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)) };
  return { from: back(6), to: ymd(today) };
}

/** Đủ các ngày trong khoảng (ngày không bán = 0) để biểu đồ không bị thủng. */
function fillDays(r: Report) {
  const map = new Map(r.days.map((d) => [d.day, d]));
  const out: Report['days'] = [];
  for (let d = new Date(`${r.from}T00:00:00`); ymd(d) <= r.to; d.setDate(d.getDate() + 1)) {
    out.push(map.get(ymd(d)) ?? { day: ymd(d), orders: 0, revenue: 0 });
  }
  return out;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; day?: string }> }) {
  const sp = await searchParams;
  const custom = isDay(sp.from) && isDay(sp.to) && sp.from <= sp.to;
  const key: RangeKey = custom ? 'custom' : (['today', '30d', 'month', 'lastMonth'] as const).find((k) => k === sp.range) ?? '7d';
  const { from, to } = custom ? { from: sp.from!, to: sp.to! } : rangeOf(key);
  const qs = custom ? `from=${from}&to=${to}` : `range=${key}`;

  let r: Report;
  try {
    r = await portalBackend<Report>(`/portal/reports/sales?from=${from}&to=${to}`);
  } catch (err) {
    return (
      <div className="stack" style={{ gap: 20 }}>
        <PageHeader title="Doanh thu" />
        <RangePicker value={key} from={from} to={to} />
        <Alert>{(err as Error).message}</Alert>
      </div>
    );
  }
  const days = fillDays(r);
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const methodTotal = r.methods.reduce((s, m) => s + m.amount, 0);
  // Ngày đang xem chi tiết: chọn trong bảng; khoảng chỉ 1 ngày thì mở luôn ngày đó
  const day = isDay(sp.day) ? sp.day : from === to ? from : null;
  const detail = day ? await portalBackend<DayReport>(`/portal/reports/day?date=${day}`) : null;
  const sellingDays = days.filter((d) => d.orders > 0).reverse();

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Doanh thu"
        subtitle={`${dayLabel(from)} → ${dayLabel(to)} · từ dữ liệu máy POS đã đồng bộ, chỉ tính đơn đã thanh toán`}
      />
      <RangePicker value={key} from={from} to={to} />
      <div className="portal-grid">
        <Stat label="Doanh thu" value={`${formatVnd(r.revenue)}đ`} hint={r.refunds ? `đã trừ trả hàng ${formatVnd(r.refunds)}đ` : undefined} />
        <Stat label="Số đơn" value={r.orders.toLocaleString('vi-VN')} />
        <Stat label="Trung bình / đơn" value={`${formatVnd(r.orders ? Math.round(r.revenue / r.orders) : 0)}đ`} />
      </div>

      {r.orders === 0 && <Alert tone="info">Chưa có đơn đã thanh toán trong khoảng này (hoặc máy POS chưa đồng bộ — kiểm tra Cài đặt → Đồng bộ cloud trên máy).</Alert>}

      {days.length > 1 && (
        <Card title="Theo ngày" description="Bấm vào cột để xem ngày đó đã bán gì">
          <div className="bars" role="img" aria-label="Biểu đồ doanh thu theo ngày">
            {days.map((d) => (
              <Link
                key={d.day}
                href={`/portal/reports?${qs}&day=${d.day}`}
                scroll={false}
                className={d.day === day ? 'bars__col bars__col--active' : 'bars__col'}
                title={`${dayLabel(d.day)}: ${formatVnd(d.revenue)}đ · ${d.orders} đơn`}
              >
                <div className="bars__bar" style={{ height: `${(d.revenue / max) * 100}%` }} />
                <span className="bars__label">
                  {d.day.slice(8)}/{d.day.slice(5, 7)}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {detail && (
        <Card
          title={`Đã bán ngày ${dayLabel(detail.date)}`}
          description={`${detail.orderCount} đơn · ${formatVnd(detail.revenue)}đ`}
          actions={
            days.length > 1 ? (
              <Link href={`/portal/reports?${qs}`} scroll={false} className="muted" style={{ fontSize: 13 }}>
                Đóng
              </Link>
            ) : undefined
          }
        >
          {detail.orderCount === 0 ? (
            <p className="muted">Ngày này không có đơn đã thanh toán.</p>
          ) : (
            <div className="portal-grid portal-grid--2">
              <div>
                <h3 className="report-sub">Mặt hàng</h3>
                <TableWrap>
                  <table className="ui-table ui-table--compact">
                    <thead>
                      <tr>
                        <th>Sản phẩm</th>
                        <th className="num">SL</th>
                        <th className="num">Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.items.map((i) => (
                        <tr key={i.name}>
                          <td>{i.name}</td>
                          <td className="num">{i.qty}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatVnd(i.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </div>
              <div>
                <h3 className="report-sub">Đơn hàng</h3>
                <TableWrap>
                  <table className="ui-table ui-table--compact">
                    <thead>
                      <tr>
                        <th>Giờ</th>
                        <th>Mã đơn</th>
                        <th>Thanh toán</th>
                        <th className="num">Tổng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.orders.map((o) => (
                        <tr key={o.id}>
                          <td className="nowrap">{time.format(new Date(o.createdAt))}</td>
                          <td className="mono">
                            {o.code}
                            <div className="cell-sub">{o.itemCount} mặt hàng</div>
                          </td>
                          <td>{o.method ? <Badge>{METHOD[o.method] ?? o.method}</Badge> : '—'}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatVnd(o.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </div>
            </div>
          )}
        </Card>
      )}

      {sellingDays.length > 1 && (
        <Card title="Từng ngày" description="Bấm một ngày để xem chi tiết đã bán">
          <TableWrap>
            <table className="ui-table ui-table--compact">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th className="num">Số đơn</th>
                  <th className="num">Doanh thu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sellingDays.map((d) => (
                  <tr key={d.day} className={d.day === day ? 'report-row--active' : undefined}>
                    <td className="nowrap">{dayLabel(d.day)}</td>
                    <td className="num">{d.orders}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(d.revenue)}đ
                    </td>
                    <td className="num">
                      <Link href={`/portal/reports?${qs}&day=${d.day}`} scroll={false}>
                        Xem
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      )}

      <div className="portal-grid portal-grid--2">
        <Card title="Bán chạy">
          {r.topProducts.length === 0 ? (
            <p className="muted">—</p>
          ) : (
            <ul className="invoice-mini">
              {r.topProducts.map((p) => (
                <li key={p.name}>
                  <span>{p.name}</span>
                  <span className="muted">× {p.qty}</span>
                  <span className="num" style={{ fontWeight: 600 }}>
                    {formatVnd(p.revenue)}đ
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Phương thức thanh toán">
          {r.methods.length === 0 ? (
            <p className="muted">—</p>
          ) : (
            <ul className="invoice-mini">
              {r.methods.map((m) => (
                <li key={m.method}>
                  <span>{METHOD[m.method] ?? m.method}</span>
                  <span className="muted">{Math.round((m.amount / methodTotal) * 100)}%</span>
                  <span className="num">{formatVnd(m.amount)}đ</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
