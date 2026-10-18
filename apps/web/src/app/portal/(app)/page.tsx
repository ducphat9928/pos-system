import type { Metadata } from 'next';
import { Alert, Badge, Card, PageHeader, VietQrImage } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { redirect } from 'next/navigation';
import { portalBackend, type OwnerMe } from '@/lib/portal';
import { CYCLE_LABEL, DEVICE_STATUS, DEVICE_TYPE, TENANT_STATUS, type DeviceStatus, type DeviceType, type TenantStatus } from '@/lib/types';
import { SerialText } from '@/components/SerialText';

export const metadata: Metadata = { title: 'Tổng quan cửa hàng' };

interface Overview {
  tenant: {
    name: string;
    code: string;
    status: TenantStatus;
    planName: string | null;
    billingCycle: keyof typeof CYCLE_LABEL | null;
    subStatus: 'trial' | 'active' | null;
    periodEnd: string | null;
  };
  openInvoices: {
    id: string;
    code: string;
    total: number;
    paidAmount: number;
    dueDate: string;
    items: { type: string; description: string; amount: number }[];
    payment: { bankBin: string; accountNo: string; accountName: string; amount: number; description: string } | null;
  }[];
  posInstallations: { terminalNo: number; machineName: string | null; appVersion: string | null; lastSeenAt: string | null }[];
  devices: { serial: string; status: DeviceStatus; ownership: 'sold' | 'loan'; warrantyUntil: string | null; type: DeviceType; brand: string; model: string }[];
  sync: { records: number; lastReceivedAt: string | null };
}

interface InvoiceRow {
  id: string;
  code: string;
  total: number;
  status: 'open' | 'paid';
  createdAt: string;
  paidAt: string | null;
}

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });
const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

function daysLeft(iso: string | null): number | null {
  return iso ? Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000) : null;
}

export default async function PortalHome() {
  // Thu ngân không xem tổng quan shop → vào thẳng trang tải app
  if ((await portalBackend<OwnerMe>('/portal/me')).role !== 'owner') redirect('/portal/download');
  const [o, invoices] = await Promise.all([portalBackend<Overview>('/portal/overview'), portalBackend<InvoiceRow[]>('/portal/invoices')]);
  const t = o.tenant;
  const st = TENANT_STATUS[t.status];
  const left = daysLeft(t.periodEnd);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            {t.name} <Badge tone={st.tone}>{st.label}</Badge>
          </span>
        }
        subtitle={<span className="mono">{t.code}</span>}
      />

      {o.openInvoices.map((inv) => (
        <Card key={inv.id} title={`Cần thanh toán · ${inv.code}`} description={`Hạn ${date.format(new Date(inv.dueDate))}`}>
          <div className="portal-pay">
            {inv.payment ? (
              <VietQrImage
                bankBin={inv.payment.bankBin}
                accountNo={inv.payment.accountNo}
                amount={inv.payment.amount}
                description={inv.payment.description}
                size={220}
              />
            ) : (
              <Alert tone="info">Liên hệ nhà cung cấp để thanh toán hoá đơn này.</Alert>
            )}
            <div className="stack" style={{ gap: 10, flex: 1, minWidth: 220 }}>
              <div className="portal-pay__amount">{formatVnd(inv.total - inv.paidAmount)}đ</div>
              <ul className="invoice-mini">
                {inv.items.map((it, i) => (
                  <li key={i}>
                    <span>{it.description}</span>
                    <span className="num">{formatVnd(it.amount)}đ</span>
                    <span />
                  </li>
                ))}
              </ul>
              {inv.payment && (
                <p className="muted" style={{ fontSize: 13 }}>
                  Quét mã bằng app ngân hàng — nội dung chuyển khoản <b className="mono">{inv.payment.description}</b>. Tiền về là hệ thống tự gia hạn, máy POS mở
                  khoá ngay.
                </p>
              )}
            </div>
          </div>
        </Card>
      ))}

      <div className="portal-grid">
        <Card title="Gói cước">
          {t.planName ? (
            <dl className="kv">
              <dt>Gói</dt>
              <dd>
                {t.planName}
                {t.subStatus === 'trial' && ' (dùng thử)'}
              </dd>
              <dt>Chu kỳ</dt>
              <dd>{t.billingCycle ? CYCLE_LABEL[t.billingCycle] : '—'}</dd>
              <dt>Hết hạn</dt>
              <dd>
                {t.periodEnd ? date.format(new Date(t.periodEnd)) : '—'}
                {left !== null && (
                  <span className={left < 0 ? 'text-danger' : left <= 7 ? 'text-danger' : 'muted'} style={{ fontSize: 13 }}>
                    {' '}
                    · {left >= 0 ? `còn ${left} ngày` : `quá hạn ${-left} ngày`}
                  </span>
                )}
              </dd>
            </dl>
          ) : (
            <p className="muted">Chưa đăng ký gói.</p>
          )}
        </Card>

        <Card title={`Máy POS · ${o.posInstallations.length}`}>
          {o.posInstallations.length === 0 ? (
            <p className="muted">Chưa có máy nào kích hoạt.</p>
          ) : (
            <ul className="invoice-mini">
              {o.posInstallations.map((p) => (
                <li key={p.terminalNo}>
                  <span>
                    <span className="mono muted">#{String(p.terminalNo).padStart(2, '0')}</span> {p.machineName ?? 'Máy POS'}
                  </span>
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    {p.lastSeenAt ? `online ${dateTime.format(new Date(p.lastSeenAt))}` : 'chưa online'}
                  </span>
                  <span />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Đồng bộ dữ liệu">
          <dl className="kv">
            <dt>Bản ghi trên cloud</dt>
            <dd>{o.sync.records.toLocaleString('vi-VN')}</dd>
            <dt>Nhận lần cuối</dt>
            <dd>{o.sync.lastReceivedAt ? dateTime.format(new Date(o.sync.lastReceivedAt)) : 'chưa có'}</dd>
          </dl>
        </Card>
      </div>

      <Card title={`Thiết bị · ${o.devices.length}`} description="Máy in, máy quét… shop đã mua — bảo hành theo từng máy">
        {o.devices.length === 0 ? (
          <p className="muted">Chưa có thiết bị.</p>
        ) : (
          <ul className="invoice-mini">
            {o.devices.map((d) => {
              const wl = daysLeft(d.warrantyUntil);
              return (
                <li key={d.serial}>
                  <span>
                    {d.brand} {d.model} <span className="muted">· {DEVICE_TYPE[d.type]}</span>
                    <div className="mono muted" style={{ fontSize: 12 }}>
                      SN <SerialText serial={d.serial} />
                    </div>
                  </span>
                  <span className={wl !== null && wl >= 0 && wl <= 30 ? 'text-danger' : 'muted'} style={{ fontSize: 12.5 }}>
                    {d.ownership === 'loan'
                      ? 'máy mượn tạm'
                      : wl === null
                        ? ''
                        : wl >= 0
                          ? `BH đến ${date.format(new Date(d.warrantyUntil!))}`
                          : 'hết bảo hành'}
                  </span>
                  <Badge tone={DEVICE_STATUS[d.status].tone}>{d.status === 'installed' ? 'Đang dùng' : DEVICE_STATUS[d.status].label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Lịch sử hoá đơn">
        {invoices.length === 0 ? (
          <p className="muted">Chưa có hoá đơn.</p>
        ) : (
          <ul className="invoice-mini">
            {invoices.map((i) => (
              <li key={i.id}>
                <span>
                  <span className="mono">{i.code}</span>{' '}
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    {date.format(new Date(i.createdAt))}
                  </span>
                </span>
                <span className="num">{formatVnd(i.total)}đ</span>
                <Badge tone={i.status === 'paid' ? 'success' : 'warning'}>{i.status === 'paid' ? 'Đã thanh toán' : 'Chờ thanh toán'}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
