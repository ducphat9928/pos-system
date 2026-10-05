import { useEffect, useState } from 'react';
import { Clock, LifeBuoy, Mail, MessageCircle, Phone, Send } from 'lucide-react';
import { INCIDENT_CATEGORY, INCIDENT_SEVERITY, phoneError, type IncidentCategory, type IncidentSeverity } from '@pos/shared-types';
import type { SupportInfo } from '@shared/ipc';
import { Alert, Button, Card, Field, FormGrid, Input, Modal, PhoneInput, Select, Stack, Textarea, useFieldErrors, useToast } from '@pos/ui';
import './settings.css';

/** Hồ sơ hỗ trợ (hotline / Zalo…) — lấy từ máy chủ, mất mạng thì dùng bản đã lưu. */
export function useSupportInfo(): SupportInfo | null {
  const [s, setS] = useState<SupportInfo | null>(null);
  useEffect(() => {
    void window.pos.support.info().then(setS, () => setS(null));
  }, []);
  return s;
}

/** Dòng "gọi hotline" dùng ở thông báo lỗi. */
export function SupportLine({ support }: { support: SupportInfo | null }) {
  if (!support?.phone && !support?.zalo) return null;
  return (
    <span className="support-line">
      Cần hỗ trợ: {support.phone && <b>{support.phone}</b>}
      {support.phone && support.zalo && ' · '}
      {support.zalo && (
        <a href={support.zalo} target="_blank" rel="noreferrer">
          Nhắn Zalo
        </a>
      )}
    </span>
  );
}

/** Hộp báo sự cố — gửi về Admin kèm phiên bản app, máy, log gần nhất. */
export function ReportIncidentModal({ onClose, errorText }: { onClose: () => void; errorText?: string }) {
  const toast = useToast();
  const support = useSupportInfo();
  const [category, setCategory] = useState<IncidentCategory>(errorText ? 'app' : 'printer');
  const [severity, setSeverity] = useState<IncidentSeverity>('normal');
  const [description, setDescription] = useState(errorText ? `Gặp lỗi: ${errorText}\n` : '');
  const [contactPhone, setContactPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fe = useFieldErrors<'description' | 'contactPhone'>();

  const submit = async () => {
    setError(null);
    const ok = fe.check({
      description: description.trim().length < 5 && 'Mô tả sự cố (ít nhất vài chữ)',
      contactPhone: phoneError(contactPhone),
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await window.pos.support.report({ category, severity, description: description.trim(), contactPhone: contactPhone.trim() || null, errorText: errorText ?? null });
      toast.success(`Đã gửi sự cố ${r.code}`, support?.phone ? `Cần gấp: gọi ${support.phone} và đọc mã ${r.code}` : 'Kỹ thuật sẽ liên hệ sớm');
      onClose();
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Mô tả/.test(msg)) fe.setErrors({ description: msg });
      else if (/^Số điện thoại/.test(msg)) fe.setErrors({ contactPhone: msg });
      else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Báo sự cố"
      subtitle="Gửi về bộ phận kỹ thuật — kèm phiên bản app, tên máy và log gần nhất để xử lý nhanh"
      size="md"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={Send} loading={busy}>
            Gửi báo cáo
          </Button>
        </>
      }
    >
      <Stack gap={14}>
        {error && (
          <Alert>
            {error}. <SupportLine support={support} />
          </Alert>
        )}
        <FormGrid>
          <Field label="Loại sự cố">
            <Select value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
              {(Object.keys(INCIDENT_CATEGORY) as IncidentCategory[]).map((k) => (
                <option key={k} value={k}>
                  {INCIDENT_CATEGORY[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mức độ">
            <Select value={severity} onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}>
              {(Object.keys(INCIDENT_SEVERITY) as IncidentSeverity[]).map((k) => (
                <option key={k} value={k}>
                  {INCIDENT_SEVERITY[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mô tả" required full error={fe.errors.description}>
            <Textarea
              autoFocus
              rows={4}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                fe.clear('description');
              }}
              placeholder="Đang gặp gì, từ lúc nào, đã thử gì…"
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
      </Stack>
    </Modal>
  );
}

/** Cài đặt → Hỗ trợ: hotline / Zalo / email / giờ hỗ trợ + nút báo sự cố. */
export function SupportCard() {
  const s = useSupportInfo();
  const [reporting, setReporting] = useState(false);
  return (
    <Card
      title={
        <span className="row">
          <LifeBuoy size={18} /> Hỗ trợ
        </span>
      }
      description="Gặp sự cố máy in, thanh toán, đồng bộ…? Gọi hotline hoặc gửi báo cáo — kỹ thuật trả lời ở Cổng chủ cửa hàng → Hỗ trợ"
      actions={
        <Button size="sm" variant="primary" icon={Send} onClick={() => setReporting(true)}>
          Báo sự cố
        </Button>
      }
    >
      {s && (s.phone || s.zalo || s.email) ? (
        <div className="support-card">
          {s.phone && (
            <span className="support-card__big">
              <Phone size={18} /> {s.phone}
            </span>
          )}
          {s.zalo && (
            <a href={s.zalo} target="_blank" rel="noreferrer">
              <MessageCircle size={16} /> Nhắn Zalo hỗ trợ
            </a>
          )}
          {s.email && (
            <span>
              <Mail size={16} /> {s.email}
            </span>
          )}
          {s.hours && (
            <span>
              <Clock size={16} /> {s.hours}
            </span>
          )}
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 13.5 }}>
          {s ? 'Nhà cung cấp chưa cập nhật số hỗ trợ — bấm “Báo sự cố” để gửi yêu cầu.' : 'Đang tải…'}
        </p>
      )}
      {reporting && <ReportIncidentModal onClose={() => setReporting(false)} />}
    </Card>
  );
}
