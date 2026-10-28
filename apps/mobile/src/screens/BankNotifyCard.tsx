import { useCallback, useEffect, useState } from 'react';
import { BellRing, Landmark } from 'lucide-react';
import { Alert, Badge, Button, Card, Checkbox, Stack, useToast } from '@pos/ui';
import { BankNotify, isNative, type BankNotifyStatus } from '../native';
import { bankNotifyEnabled, setBankNotifyEnabled } from '../bank-notify';
import { useFeature } from '../../../desktop/src/renderer/src/hooks/useLicense';

const time = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

const ERROR_TEXT: Record<string, string> = {
  not_selected: 'Cửa hàng chưa chọn nhận tiền qua máy Android — liên hệ nhà cung cấp phần mềm để chuyển nguồn nhận tiền.',
  offline: 'Mất mạng — thông báo sẽ tự gửi lại khi có mạng.',
  bad_request: 'Có thông báo không đọc được.',
};

/**
 * Tab Thêm (chỉ bản APK): máy này nhận tiền bằng cách đọc thông báo app MB Bank — miễn phí, thay cho SePay.
 * Shop phải được Admin chọn nguồn "Máy Android (MB)"; chỉ cần một máy ở quầy bật.
 */
export function BankNotifyCard() {
  const toast = useToast();
  const allowed = useFeature('bankWebhook');
  const [enabled, setEnabled] = useState(bankNotifyEnabled);
  const [status, setStatus] = useState<BankNotifyStatus | null>(null);

  const refresh = useCallback(() => {
    void BankNotify.status().then(setStatus, () => undefined);
  }, []);

  useEffect(() => {
    if (!isNative) return;
    refresh();
    // Quay lại từ màn cấp quyền → đọc lại trạng thái
    const onShow = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onShow);
    const t = setInterval(refresh, 10_000);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      clearInterval(t);
    };
  }, [refresh]);

  if (!isNative || !allowed) return null;

  const toggle = (on: boolean) => {
    setEnabled(on);
    void setBankNotifyEnabled(on).then(refresh);
  };
  const ready = enabled && status?.permission && status.bankAppInstalled;

  return (
    <Card
      title={
        <span className="row">
          <Landmark size={18} /> Nhận tiền từ thông báo MB
        </span>
      }
    >
      <Stack gap={10}>
        <div className="m-muted m-small">
          Máy này đăng nhập app MB Bank (tài khoản nhận tiền bán hàng, bật thông báo biến động số dư). Khi tiền vào, app đọc thông báo đó → tự xác nhận đơn và đọc loa trên
          mọi máy của cửa hàng. Chỉ cần một máy ở quầy bật.
        </div>
        <Checkbox checked={enabled} onChange={toggle} label="Máy này nhận tiền từ thông báo app MB Bank" />
        {enabled && status && (
          <Stack gap={8}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <b>Trạng thái:</b>
              {ready ? <Badge tone="success">Đang nghe thông báo</Badge> : <Badge tone="warning">Chưa sẵn sàng</Badge>}
              {status.lastSentAt && <span className="m-muted m-small">gửi lần cuối {time.format(new Date(status.lastSentAt))}</span>}
              {status.queued > 0 && <Badge tone="neutral">{status.queued} chờ gửi</Badge>}
            </div>
            {!status.bankAppInstalled && <Alert tone="warning">Máy chưa cài app MB Bank.</Alert>}
            {!status.permission && (
              <Alert tone="warning">
                Cần cấp quyền “Truy cập thông báo” cho Mở Hàng.{' '}
                <Button size="sm" icon={BellRing} onClick={() => void BankNotify.openPermissionSettings().catch((err: Error) => toast.error(err.message))}>
                  Cấp quyền
                </Button>
              </Alert>
            )}
            {status.lastError && <Alert tone="warning">{ERROR_TEXT[status.lastError] ?? `Máy chủ từ chối (${status.lastError}).`}</Alert>}
            <div className="m-muted m-small">
              Máy phải luôn bật, có mạng và được chạy nền (xem mục Loa báo tiền ở trên: bỏ giới hạn pin, tự khởi động). Khách sửa nội dung chuyển khoản thì loa vẫn đọc
              nhưng đơn phải bấm “Đã nhận tiền” tay.
            </div>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
