import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SHOP_TYPES, type ShopType } from '@pos/shared-types';
import { Badge, Card, PageHeader } from '@pos/ui';
import { backend, BackendError } from '@/lib/backend';
import { LEAD_NEED, LEAD_STATUS, type LeadDetail, type Tenant } from '@/lib/types';
import { LeadActions } from './LeadActions';

export const metadata: Metadata = { title: 'Khách đăng ký' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let lead: LeadDetail;
  try {
    lead = await backend<LeadDetail>(`/admin/leads/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const tenants = (await backend<Tenant[]>('/admin/tenants?limit=500')).map((t) => ({ id: t.id, name: t.name, code: t.code }));
  const st = LEAD_STATUS[lead.status];
  const type = lead.shopType && lead.shopType in SHOP_TYPES ? SHOP_TYPES[lead.shopType as ShopType] : null;
  const zaloPhone = lead.phone.replace(/^0/, '84');

  return (
    <div className="page">
      <Link href="/admin/leads" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        ← Khách đăng ký
      </Link>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            {lead.name} <Badge tone={st.tone}>{st.label}</Badge>
          </span>
        }
        subtitle={`${LEAD_NEED[lead.need]} · gửi lúc ${dateTime.format(new Date(lead.createdAt))}${lead.source ? ` từ trang ${lead.source}` : ''}`}
        actions={
          <div className="row" style={{ gap: 8 }}>
            <a className="ui-btn ui-btn--secondary" href={`tel:${lead.phone}`}>
              Gọi {lead.phone}
            </a>
            <a className="ui-btn ui-btn--primary" href={`https://zalo.me/${zaloPhone}`} target="_blank" rel="noreferrer">
              Nhắn Zalo
            </a>
          </div>
        }
      />
      <div className="detail-grid">
        <div className="stack" style={{ gap: 20 }}>
          <Card title="Thông tin khách gửi">
            <dl className="kv">
              <dt>Họ tên</dt>
              <dd>{lead.name}</dd>
              <dt>Số điện thoại</dt>
              <dd className="mono">{lead.phone}</dd>
              <dt>Cửa hàng</dt>
              <dd>{lead.shopName ?? '—'}</dd>
              <dt>Loại cửa hàng</dt>
              <dd>{type ? `${type.emoji} ${type.label}` : '—'}</dd>
              <dt>Địa chỉ</dt>
              <dd>{lead.address ?? '—'}</dd>
              <dt>Nhu cầu</dt>
              <dd>{LEAD_NEED[lead.need]}</dd>
              <dt>Ghi chú của khách</dt>
              <dd style={{ whiteSpace: 'pre-wrap' }}>{lead.message ?? '—'}</dd>
              {lead.tenantId && (
                <>
                  <dt>Cửa hàng đã tạo</dt>
                  <dd>
                    <Link href={`/admin/tenants/${lead.tenantId}`}>
                      {lead.tenantName} ({lead.tenantCode})
                    </Link>
                  </dd>
                </>
              )}
            </dl>
          </Card>
          {lead.others.length > 0 && (
            <Card title={`Số này còn gửi ${lead.others.length} lần khác`}>
              <ul className="invoice-mini">
                {lead.others.map((o) => (
                  <li key={o.id}>
                    <Link href={`/admin/leads/${o.id}`}>{dateTime.format(new Date(o.createdAt))}</Link>
                    <span className="muted">
                      {LEAD_NEED[o.need]}
                      {o.shopName ? ` · ${o.shopName}` : ''}
                    </span>
                    <Badge tone={LEAD_STATUS[o.status].tone}>{LEAD_STATUS[o.status].label}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="stack" style={{ gap: 20 }}>
          <LeadActions lead={lead} tenants={tenants} />
          <Card title="Lịch sử chăm sóc">
            {lead.events.length === 0 ? (
              <p className="muted" style={{ fontSize: 13.5 }}>
                Chưa liên hệ khách này.
              </p>
            ) : (
              <ol className="lead-timeline">
                {lead.events.map((e) => (
                  <li key={e.id}>
                    <div className="lead-timeline__head">
                      {e.toStatus ? (
                        <>
                          {e.fromStatus && <Badge tone={LEAD_STATUS[e.fromStatus].tone}>{LEAD_STATUS[e.fromStatus].label}</Badge>} →{' '}
                          <Badge tone={LEAD_STATUS[e.toStatus].tone}>{LEAD_STATUS[e.toStatus].label}</Badge>
                        </>
                      ) : (
                        <b>Ghi chú</b>
                      )}
                      <span className="muted">
                        {dateTime.format(new Date(e.createdAt))}
                        {e.actorName ? ` · ${e.actorName}` : ''}
                      </span>
                    </div>
                    {e.note && <p>{e.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
