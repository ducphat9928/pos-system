'use client';

import { useState, useTransition } from 'react';
import { Save } from 'lucide-react';
import { Button, Card, Field, Select, Stack, Textarea, useFieldErrors, useToast } from '@pos/ui';
import { LEAD_STATUS, type LeadDetail, type LeadStatus } from '@/lib/types';
import { updateLead } from '../../../actions';

/** Chăm sóc khách: đổi trạng thái + ghi chú lần này (vào lịch sử); ghi chú chung; gắn cửa hàng đã tạo. */
export function LeadActions({ lead, tenants }: { lead: LeadDetail; tenants: { id: string; name: string; code: string }[] }) {
  const toast = useToast();
  const [status, setStatus] = useState<LeadStatus>(lead.status);
  const [note, setNote] = useState('');
  const [adminNote, setAdminNote] = useState(lead.adminNote ?? '');
  const [tenantId, setTenantId] = useState(lead.tenantId ?? '');
  const fe = useFieldErrors<'note' | 'adminNote' | 'tenantId'>();
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await updateLead(lead.id, {
        status,
        note: note.trim() || null,
        ...(adminNote.trim() !== (lead.adminNote ?? '') ? { adminNote: adminNote.trim() || null } : {}),
        ...(tenantId !== (lead.tenantId ?? '') ? { tenantId: tenantId || null } : {}),
      });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return void toast.error('Không lưu được', r.error);
      }
      toast.success(status !== lead.status ? `Đã chuyển sang “${LEAD_STATUS[status].label}”` : 'Đã lưu');
      setNote('');
    });

  return (
    <Card title="Chăm sóc khách">
      <Stack gap={14}>
        <div className="lead-status-pick" role="radiogroup" aria-label="Trạng thái">
          {(Object.keys(LEAD_STATUS) as LeadStatus[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={status === k} className={`lead-status-pick__btn lead-status-pick__btn--${LEAD_STATUS[k].tone}${status === k ? ' is-on' : ''}`} onClick={() => setStatus(k)}>
              {LEAD_STATUS[k].label}
            </button>
          ))}
        </div>
        <Field label="Ghi chú lần liên hệ này" error={fe.errors.note} hint="Lưu vào lịch sử chăm sóc, vd: đã gọi, hẹn thứ 5 qua quán lắp máy">
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              fe.clear('note');
            }}
          />
        </Field>
        <Field label="Ghi chú chung về khách" error={fe.errors.adminNote}>
          <Textarea
            rows={3}
            value={adminNote}
            onChange={(e) => {
              setAdminNote(e.target.value);
              fe.clear('adminNote');
            }}
            placeholder="Nhu cầu, ngân sách, người quyết định…" />
        </Field>
        <Field label="Cửa hàng đã tạo cho khách" error={fe.errors.tenantId} hint="Gắn khi khách đã chốt và đã tạo cửa hàng ở mục Cửa hàng">
          <Select
            value={tenantId}
            onChange={(e) => {
              setTenantId(e.target.value);
              fe.clear('tenantId');
            }}
          >
            <option value="">— Chưa có —</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code})
              </option>
            ))}
          </Select>
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="primary" icon={Save} loading={pending} onClick={save}>
            Lưu
          </Button>
        </div>
      </Stack>
    </Card>
  );
}
