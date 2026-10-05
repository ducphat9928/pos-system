'use client';

import { useState, useTransition } from 'react';
import { Save } from 'lucide-react';
import { INCIDENT_STATUS, type IncidentStatus } from '@pos/shared-types';
import { Button, Card, Checkbox, Field, Select, Stack, Textarea, useFieldErrors, useToast } from '@pos/ui';
import type { AdminIncidentDetail } from '@/lib/types';
import { updateIncident } from '../../../actions';

/** Xử lý sự cố: trạng thái, người phụ trách, trả lời chủ shop (hiện ở Cổng chủ cửa hàng) hoặc ghi chú nội bộ. */
export function IncidentActions({ incident }: { incident: AdminIncidentDetail }) {
  const toast = useToast();
  const [status, setStatus] = useState<IncidentStatus>(incident.status);
  const [assignedTo, setAssignedTo] = useState(incident.assignedTo ?? '');
  const [note, setNote] = useState('');
  const [isPublic, setPublic] = useState(true);
  const [adminNote, setAdminNote] = useState(incident.adminNote ?? '');
  const fe = useFieldErrors<'note' | 'adminNote' | 'assignedTo'>();
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await updateIncident(incident.id, {
        status,
        note: note.trim() || null,
        public: isPublic,
        ...(assignedTo !== (incident.assignedTo ?? '') ? { assignedTo: assignedTo || null } : {}),
        ...(adminNote.trim() !== (incident.adminNote ?? '') ? { adminNote: adminNote.trim() || null } : {}),
      });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return void toast.error('Không lưu được', r.error);
      }
      toast.success(status !== incident.status ? `Đã chuyển sang “${INCIDENT_STATUS[status].label}”` : 'Đã lưu');
      setNote('');
    });

  return (
    <Card title="Xử lý sự cố">
      <Stack gap={14}>
        <div className="lead-status-pick" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }} role="radiogroup" aria-label="Trạng thái">
          {(Object.keys(INCIDENT_STATUS) as IncidentStatus[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={status === k}
              className={`lead-status-pick__btn lead-status-pick__btn--${INCIDENT_STATUS[k].tone}${status === k ? ' is-on' : ''}`}
              onClick={() => setStatus(k)}
            >
              {INCIDENT_STATUS[k].label}
            </button>
          ))}
        </div>
        <Field label="Người phụ trách" error={fe.errors.assignedTo}>
          <Select
            value={assignedTo}
            onChange={(e) => {
              setAssignedTo(e.target.value);
              fe.clear('assignedTo');
            }}
          >
            <option value="">— Chưa giao —</option>
            {incident.admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={isPublic ? 'Trả lời chủ shop' : 'Ghi chú nội bộ'} error={fe.errors.note} hint={isPublic ? 'Hiện ở Cổng chủ cửa hàng → Hỗ trợ' : 'Chỉ Admin / kỹ thuật thấy'}>
          <Textarea
            rows={3}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              fe.clear('note');
            }}
            placeholder={isPublic ? 'Đã kiểm tra từ xa, anh/chị thử khởi động lại máy in…' : 'Nghi dây USB lỏng, hẹn qua thay…'} />
        </Field>
        <Checkbox checked={isPublic} onChange={setPublic} label="Gửi cho chủ shop xem" />
        <Field label="Ghi chú chung (nội bộ)" error={fe.errors.adminNote}>
          <Textarea
            rows={2}
            value={adminNote}
            onChange={(e) => {
              setAdminNote(e.target.value);
              fe.clear('adminNote');
            }}
          />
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
