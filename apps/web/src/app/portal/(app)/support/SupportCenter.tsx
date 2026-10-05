'use client';

import { useState, useTransition } from 'react';
import { Clock, Mail, MapPin, MessageCircle, Phone, Send } from 'lucide-react';
import {
  INCIDENT_CATEGORY,
  INCIDENT_SEVERITY,
  INCIDENT_STATUS,
  phoneError,
  type IncidentCategory,
  type IncidentSeverity,
  type IncidentStatus,
} from '@pos/shared-types';
import { Alert, Badge, Button, Card, Field, FormGrid, Input, PhoneInput, Select, Stack, Textarea, useFieldErrors, useToast } from '@pos/ui';
import type { SupportInfo } from '@/lib/support';
import { reportIncident } from '../../actions';

export interface OwnerIncident {
  id: string;
  code: string;
  source: 'portal' | 'desktop' | 'mobile';
  category: IncidentCategory;
  severity: IncidentSeverity;
  description: string;
  status: IncidentStatus;
  createdAt: string;
  resolvedAt: string | null;
  replies: { note: string | null; toStatus: IncidentStatus | null; createdAt: string }[];
}

const SOURCE = { portal: 'Cổng chủ shop', desktop: 'Máy bán hàng', mobile: 'Điện thoại' } as const;
// Tự định dạng giờ VN (không dùng Intl) — server và trình duyệt ra chuỗi giống nhau
const at = (iso: string) => {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

/** Liên hệ nhà cung cấp + gửi báo cáo sự cố + theo dõi tiến độ xử lý. */
export function SupportCenter({ incidents, support, errorRef }: { incidents: OwnerIncident[]; support: SupportInfo; errorRef: string | null }) {
  const toast = useToast();
  const [category, setCategory] = useState<IncidentCategory>(errorRef ? 'app' : 'printer');
  const [severity, setSeverity] = useState<IncidentSeverity>('normal');
  const [description, setDescription] = useState(errorRef ? `Trang Cổng chủ cửa hàng báo lỗi (${errorRef}). ` : '');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'category' | 'severity' | 'description' | 'contactName' | 'contactPhone'>();
  const [pending, start] = useTransition();
  const { phone, zalo, email, address, hours } = support;

  const submit = () =>
    start(async () => {
      setError(null);
      const ok = fe.check({
        description: description.trim().length < 5 && (description.trim() ? 'Mô tả rõ hơn (ít nhất 5 ký tự)' : 'Nhập mô tả sự cố'),
        contactPhone: phoneError(contactPhone),
      });
      if (!ok) return;
      const r = await reportIncident({
        category,
        severity,
        description: description.trim(),
        contactName: contactName.trim() || null,
        contactPhone: contactPhone.trim() || null,
        context: { userAgent: navigator.userAgent, page: location.pathname, ...(errorRef ? { errorRef } : {}) },
      });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(`Đã gửi sự cố ${r.code}`, severity === 'urgent' && phone ? `Cần gấp: gọi ${phone} và đọc mã ${r.code}` : 'Kỹ thuật sẽ liên hệ sớm');
      setDescription('');
    });

  return (
    <div className="support-grid">
      <Stack gap={20}>
        <Card title="Gửi báo cáo sự cố" description="Ghi rõ đang gặp gì, từ lúc nào, ở máy nào — kỹ thuật xử lý nhanh hơn">
          <form noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Stack gap={14}>
              {error && (
                <Alert>
                  {error}
                  {phone && ` — cần gấp gọi ${phone}`}
                </Alert>
              )}
              <FormGrid>
                <Field label="Loại sự cố" error={fe.errors.category}>
                  <Select value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
                    {(Object.keys(INCIDENT_CATEGORY) as IncidentCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {INCIDENT_CATEGORY[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Mức độ" error={fe.errors.severity}>
                  <Select value={severity} onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}>
                    {(Object.keys(INCIDENT_SEVERITY) as IncidentSeverity[]).map((k) => (
                      <option key={k} value={k}>
                        {INCIDENT_SEVERITY[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Mô tả sự cố" required full error={fe.errors.description}>
                  <Textarea
                    rows={4}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      fe.clear('description');
                    }}
                    placeholder="VD: Máy in bill ở quầy 1 không in được từ 9h sáng, đèn báo đỏ…" />
                </Field>
                <Field label="Người liên hệ" error={fe.errors.contactName}>
                  <Input
                    value={contactName}
                    onChange={(e) => {
                      setContactName(e.target.value);
                      fe.clear('contactName');
                    }}
                  />
                </Field>
                <Field label="SĐT liên hệ" error={fe.errors.contactPhone} hint="Bỏ trống = gọi SĐT của cửa hàng">
                  <PhoneInput
                    value={contactPhone}
                    onChange={(e) => {
                      setContactPhone(e.target.value);
                      fe.clear('contactPhone');
                    }}
                  />
                </Field>
              </FormGrid>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <Button type="submit" variant="primary" icon={Send} loading={pending}>
                  Gửi báo cáo
                </Button>
              </div>
            </Stack>
          </form>
        </Card>

        <Card title={`Sự cố đã gửi · ${incidents.length}`}>
          {incidents.length === 0 ? (
            <p className="muted" style={{ fontSize: 13.5 }}>
              Chưa có sự cố nào.
            </p>
          ) : (
            <ul className="incident-list">
              {incidents.map((i) => (
                <li key={i.id}>
                  <div className="incident-list__head">
                    <b className="mono">{i.code}</b>
                    <Badge tone={INCIDENT_STATUS[i.status].tone}>{INCIDENT_STATUS[i.status].label}</Badge>
                    {i.severity === 'urgent' && <Badge tone="danger">Khẩn cấp</Badge>}
                    <span className="muted">
                      {INCIDENT_CATEGORY[i.category]} · {SOURCE[i.source]} · {at(i.createdAt)}
                    </span>
                  </div>
                  <p>{i.description}</p>
                  {i.replies.filter((r) => r.note).map((r, k) => (
                    <div key={k} className="incident-list__reply">
                      <b>Kỹ thuật trả lời</b> <span className="muted">{at(r.createdAt)}</span>
                      <div>{r.note}</div>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Stack>

      <Card title="Liên hệ hỗ trợ">
        {phone || zalo || email ? (
          <div className="support-contact">
            {phone && (
              <a className="support-contact__big" href={`tel:${phone.replace(/\s/g, '')}`}>
                <Phone size={20} /> {phone}
              </a>
            )}
            {zalo && (
              <a className="ui-btn ui-btn--primary" href={zalo} target="_blank" rel="noreferrer">
                <MessageCircle size={16} /> Nhắn Zalo hỗ trợ
              </a>
            )}
            {email && (
              <a href={`mailto:${email}`}>
                <Mail size={15} /> {email}
              </a>
            )}
            {address && (
              <span>
                <MapPin size={15} /> {address}
              </span>
            )}
            {hours && (
              <span>
                <Clock size={15} /> {hours}
              </span>
            )}
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Gửi báo cáo bên cạnh — kỹ thuật sẽ liên hệ lại.
          </p>
        )}
      </Card>
    </div>
  );
}
