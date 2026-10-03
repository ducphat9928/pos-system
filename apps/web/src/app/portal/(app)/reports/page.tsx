import type { Metadata } from 'next';
import { Alert, Card, PageHeader, Stat } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { portalBackend } from '@/lib/portal';
import { RangePicker, type RangeKey } from './RangePicker';

export const metadata: Metadata = { title: 'Doanh thu' };

interface Report {
  from: string;
  to: string;
  revenue: number;
  orders: number;
  days: { day: string; orders: number; revenue: number }[];
  topProducts: { name: string; qty: number; revenue: number }[];
  methods: { method: string; amount: number }[];
}

const METHOD: Record<string, string> = { cash: 'Tiền mặt', vietqr: 'Chuyển khoản', card: 'Thẻ' };

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD. */
function vnToday(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range } = await searchParams;
  const key: RangeKey = range === 'today' || range === '30d' || range === 'month' ? range : '7d';
  const { from, to } = rangeOf(key);
  const r = await portalBackend<Report>(`/portal/reports/sales?from=${from}&to=${to}`);
  const days = fillDays(r);
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const methodTotal = r.methods.reduce((s, m) => s + m.amount, 0);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Doanh thu" subtitle="Từ dữ liệu máy POS đã đồng bộ — đơn đã thanh toán" actions={<RangePicker value={key} />} />
      <div className="portal-grid">
        <Stat label="Doanh thu" value={`${formatVnd(r.revenue)}đ`} />
        <Stat label="Số đơn" value={r.orders.toLocaleString('vi-VN')} />
        <Stat label="Trung bình / đơn" value={`${formatVnd(r.orders ? Math.round(r.revenue / r.orders) : 0)}đ`} />
      </div>

      {r.orders === 0 && <Alert tone="info">Chưa có đơn đã thanh toán trong khoảng này (hoặc máy POS chưa đồng bộ — kiểm tra Cài đặt → Đồng bộ cloud trên máy).</Alert>}

      <Card title="Theo ngày">
        <div className="bars" role="img" aria-label="Biểu đồ doanh thu theo ngày">
          {days.map((d) => (
            <div key={d.day} className="bars__col" title={`${d.day}: ${formatVnd(d.revenue)}đ · ${d.orders} đơn`}>
              <div className="bars__bar" style={{ height: `${(d.revenue / max) * 100}%` }} />
              <span className="bars__label">{d.day.slice(8)}/{d.day.slice(5, 7)}</span>
            </div>
          ))}
        </div>
      </Card>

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
