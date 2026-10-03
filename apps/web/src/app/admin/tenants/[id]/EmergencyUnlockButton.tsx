'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, LockOpen } from 'lucide-react';
import { Alert, Button, Modal, Stack, Textarea, useToast } from '@pos/ui';
import { issueEmergencyUnlock } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** Cấp mã mở khoá 72 giờ khi shop bị khoá mà không thể gia hạn ngay (mất mạng, ngân hàng lỗi…). */
export function EmergencyUnlockButton({ tenantId, locked }: { tenantId: string; locked: boolean }) {
  const toast = useToast();
  const [issued, setIssued] = useState<{ token: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const issue = () =>
    start(async () => {
      const r = await issueEmergencyUnlock(tenantId);
      if (r.ok) setIssued(r);
      else toast.error('Không cấp được mã', r.error);
    });

  return (
    <>
      <Button size="sm" variant={locked ? 'danger' : 'secondary'} icon={LockOpen} loading={pending} onClick={issue}>
        Mở khoá khẩn cấp 72 giờ
      </Button>
      {issued && (
        <Modal title="Mã mở khoá khẩn cấp" subtitle={`Hiệu lực đến ${dateTime.format(new Date(issued.expiresAt))}`} size="md" onClose={() => setIssued(null)}>
          <Stack gap={14}>
            <Textarea readOnly rows={5} className="mono" value={issued.token} onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="primary"
              block
              icon={copied ? Check : Copy}
              onClick={() => void navigator.clipboard.writeText(issued.token).then(() => setCopied(true))}
            >
              {copied ? 'Đã sao chép — gửi qua Zalo' : 'Sao chép mã'}
            </Button>
            <Alert tone="warning">
              Chủ shop dán mã vào app: Cài đặt → Bản quyền → “Nhập mã mở khoá”. Dùng được cho mọi máy của shop trong 72 giờ, kể cả khi mất mạng. Mỗi lần cấp đều được ghi
              nhật ký.
            </Alert>
          </Stack>
        </Modal>
      )}
    </>
  );
}
