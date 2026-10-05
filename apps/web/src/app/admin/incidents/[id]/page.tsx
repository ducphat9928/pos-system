import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { INCIDENT_CATEGORY, INCIDENT_SEVERITY, INCIDENT_STATUS, type IncidentStatus } from '@pos/shared-types';
import { Badge, Card, PageHeader } from '@pos/ui';
import { backend, BackendError } from '@/lib/backend';
import { INCIDENT_SOURCE, type AdminIncidentDetail } from '@/lib/types';
import { IncidentActions } from './IncidentActions';

export const metadata: Metadata = { title: 'Sự cố' };

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export default async function IncidentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let inc: AdminIncidentDetail;
  try {
    inc = await backend<AdminIncidentDetail>(`/admin/incidents/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof BackendError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const st = INCIDENT_STATUS[inc.status];
  const logs = typeof inc.context['logs'] === 'string' ? (inc.context['logs'] as string) : null;
  const ctx = Object.fromEntries(Object.entries(inc.context).filter(([k]) => k !== 'logs'));

  return (
    <div className="page">
      <Link href="/admin/incidents" className="row muted" style={{ marginBottom: 12, textDecoration: 'none', fontSize: 13 }}>
        ← Sự cố
      </Link>
      <PageHeader
        title={
          <span className="row" style={{ gap: 12 }}>
            <span className="mono">{inc.code}</span> <Badge tone={st.tone}>{st.label}</Badge>
            {inc.severity === 'urgent' && <Badge tone="danger">Khẩn cấp</Badge>}
          </span>
        }
        subtitle={`${INCIDENT_CATEGORY[inc.category]} · gửi từ ${INCIDENT_SOURCE[inc.source]} lúc ${dateTime.format(new Date(inc.createdAt))}`}
        actions={
          inc.contactPhone && (
            <div className="row" style={{ gap: 8 }}>
              <a className="ui-btn ui-btn--secondary" href={`tel:${inc.contactPhone}`}>
                Gọi {inc.contactPhone}
              </a>
              <a className="ui-btn ui-btn--primary" href={`https://zalo.me/${inc.contactPhone.replace(/\D/g, '').replace(/^0/, '84')}`} target="_blank" rel="noreferrer">
                Nhắn Zalo
              </a>
            </div>
          )
        }
      />
      <div className="detail-grid">
        <div className="stack" style={{ gap: 20 }}>
          <Card title="Nội dung sự cố">
            <dl className="kv">
              <dt>Cửa hàng</dt>
              <dd>
                {inc.tenantId ? (
                  <Link href={`/admin/tenants/${inc.tenantId}`}>
                    {inc.tenantName} ({inc.tenantCode})
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
              <dt>Người báo</dt>
              <dd>{[inc.contactName ?? inc.createdByName, inc.contactPhone].filter(Boolean).join(' · ') || '—'}</dd>
              <dt>Mức độ</dt>
              <dd>{INCIDENT_SEVERITY[inc.severity]}</dd>
              <dt>Mô tả</dt>
              <dd style={{ whiteSpace: 'pre-wrap' }}>{inc.description}</dd>
              {inc.resolvedAt && (
                <>
                  <dt>Xử lý xong</dt>
                  <dd>{dateTime.format(new Date(inc.resolvedAt))}</dd>
                </>
              )}
            </dl>
          </Card>
          {Object.keys(ctx).length > 0 && (
            <Card title="Thông tin kỹ thuật" description="App / trình duyệt tự gửi kèm">
              <pre className="incident-context">{JSON.stringify(ctx, null, 2)}</pre>
            </Card>
          )}
          {logs && (
            <Card title="Log gần nhất của máy">
              <pre className="incident-context">{logs}</pre>
            </Card>
          )}
        </div>
        <div className="stack" style={{ gap: 20 }}>
          <IncidentActions incident={inc} />
          <Card title="Lịch sử xử lý">
            {inc.events.length === 0 ? (
              <p className="muted" style={{ fontSize: 13.5 }}>
                Chưa xử lý.
              </p>
            ) : (
              <ol className="lead-timeline">
                {inc.events.map((e) => (
                  <li key={e.id}>
                    <div className="lead-timeline__head">
                      {e.toStatus ? (
                        <>
                          {e.fromStatus && <Badge tone={INCIDENT_STATUS[e.fromStatus as IncidentStatus].tone}>{INCIDENT_STATUS[e.fromStatus as IncidentStatus].label}</Badge>} →{' '}
                          <Badge tone={INCIDENT_STATUS[e.toStatus as IncidentStatus].tone}>{INCIDENT_STATUS[e.toStatus as IncidentStatus].label}</Badge>
                        </>
                      ) : (
                        <b>Ghi chú</b>
                      )}
                      <Badge tone={e.public ? 'primary' : 'neutral'}>{e.public ? 'Chủ shop thấy' : 'Nội bộ'}</Badge>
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
