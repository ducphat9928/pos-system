import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Alert, Button, Stack, useToast } from '@pos/ui';
import type { LicenseState } from '@shared/ipc';
import { pos } from '../api';

type Active = Extract<LicenseState, { status: 'active' }>;

/** Lý do không bán được (hiện trong toast khi bấm thêm món). */
export function lockReason(l: Active): string {
  if (l.offline?.exceeded) return `Máy đã quá ${l.offline.maxDays} ngày chưa kết nối Internet — bật mạng để xác thực rồi bán tiếp.`;
  return 'Gói cước đã hết hạn — chưa tạo được đơn mới. Chủ shop gia hạn ở Cổng chủ shop.';
}

/**
 * Thông báo về license đầu màn bán hàng / tab Thêm:
 * - bắt buộc lên mạng xác thực định kỳ (chế độ mạng của shop): sắp đến hạn → nhắc, quá hạn → khoá, có nút Kiểm tra lại;
 * - hết hạn gói → khoá.
 */
export function LicenseNotice({ license, onChange }: { license: Active; onChange: (s: LicenseState) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const off = license.offline;
  const offlineSoon = off && !license.unlockUntil && (off.exceeded || off.daysLeft <= 2);

  if (!offlineSoon && license.canSell) return null;

  async function retry() {
    setBusy(true);
    try {
      onChange(await pos.license.refresh());
      toast.success('Đã xác thực — bán hàng bình thường');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (offlineSoon) {
    return (
      <Alert tone={off.exceeded ? 'danger' : 'warning'}>
        <Stack gap={8}>
          <span>
            {off.exceeded
              ? `Máy đã quá ${off.maxDays} ngày chưa kết nối Internet — đã khoá tạo đơn mới. Bật Wi-Fi / 4G rồi bấm Kiểm tra lại.`
              : `Còn ${Math.max(off.daysLeft, 0)} ngày phải kết nối Internet để xác thực (bắt buộc mỗi ${off.maxDays} ngày) — bật mạng vài giây là đủ.`}
          </span>
          <Button size="sm" icon={RefreshCw} loading={busy} onClick={() => void retry()}>
            Kiểm tra lại
          </Button>
        </Stack>
      </Alert>
    );
  }
  return <Alert tone="warning">{lockReason(license)}</Alert>;
}
