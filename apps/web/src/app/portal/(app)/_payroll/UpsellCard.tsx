import { Alert } from '@pos/ui';

/** Gói chưa có chấm công & tính lương. */
export function PayrollUpsell() {
  return (
    <Alert tone="info">
      Chấm công & tính lương có trong gói <b>Bán lẻ Nâng cao</b> và <b>F&B / Spa Chuyên nghiệp</b> — dành cho cửa hàng vừa và lớn. Liên hệ nhà cung cấp
      để nâng gói.
    </Alert>
  );
}
