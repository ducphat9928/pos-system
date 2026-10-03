import { useState } from 'react';
import { CreditCard, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import type { LicensePhase } from '@pos/shared-types';
import { Alert, Badge, Button, Card, Stack, useToast, type Tone } from '@pos/ui';
import { useLicense } from '../../hooks/useLicense';
import { formatDateTime } from '../../lib/format';
import { RenewModal } from './RenewModal';
import { UnlockModal } from './UnlockModal';
import './license.css';

const PHASE: Record<LicensePhase, { label: string; tone: Tone }> = {
  ok: { label: 'Đang hoạt động', tone: 'success' },
  expiring: { label: 'Sắp hết hạn', tone: 'warning' },
  grace: { label: 'Ân hạn', tone: 'warning' },
  soft_locked: { label: 'Khoá mềm', tone: 'danger' },
  suspended: { label: 'Tạm khoá', tone: 'danger' },
  archived: { label: 'Lưu trữ', tone: 'neutral' },
};

const CYCLE = { monthly: 'tháng', semiannual: '6 tháng', yearly: 'năm' } as const;

/** Thông tin bản quyền ở màn Cài đặt. */
export function LicenseCard() {
  const toast = useToast();
  const { license, refresh } = useLicense();
  const [busy, setBusy] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  if (license?.status !== 'active') return null;
  const { claims, phase, daysLeft } = license;
  const p = PHASE[phase];

  const doRefresh = async () => {
    setBusy(true);
    try {
      await refresh();
      toast.success('Đã cập nhật bản quyền từ máy chủ');
    } catch (e) {
      toast.error('Không làm mới được', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <ShieldCheck size={18} /> Bản quyền
        </span>
      }
      description={`${claims.tenant.name} · ${claims.tenant.code}`}
      actions={
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" icon={RefreshCw} loading={busy} onClick={() => void doRefresh()}>
            Làm mới
          </Button>
          <Button size="sm" icon={KeyRound} onClick={() => setUnlocking(true)}>
            Nhập mã mở khoá
          </Button>
          <Button size="sm" variant="primary" icon={CreditCard} onClick={() => setRenewing(true)}>
            Gia hạn
          </Button>
        </div>
      }
    >
      <Stack gap={14}>
        <div className="license-head">
          <Badge tone={p.tone}>{p.label}</Badge>
          {claims.plan ? (
            <span>
              <b>{claims.plan.name}</b> · {claims.plan.isTrial ? 'dùng thử' : `đóng theo ${CYCLE[claims.plan.billingCycle]}`}
            </span>
          ) : (
            <span className="muted">Chưa có gói cước</span>
          )}
        </div>
        {claims.periodEnd && (
          <div>
            <div className="license-days">{daysLeft !== null && daysLeft >= 0 ? `Còn ${daysLeft} ngày` : `Quá hạn ${Math.abs(daysLeft ?? 0)} ngày`}</div>
            <div className="muted" style={{ fontSize: 13 }}>
              Hết hạn {formatDateTime(claims.periodEnd)} · tối đa {claims.limits.maxPosDevices} máy POS
            </div>
          </div>
        )}
        {license.unlockUntil && <Alert tone="info">Đang dùng mã mở khoá khẩn cấp đến {formatDateTime(license.unlockUntil)}.</Alert>}
        {!license.canSell && (
          <Alert tone="danger">Đang khoá tạo đơn mới và in hoá đơn. Gia hạn hoặc nhập mã mở khoá để tiếp tục bán hàng.</Alert>
        )}
        {license.clockRollback && <Alert tone="warning">Giờ máy tính đang bị lùi. Hãy chỉnh lại giờ và kết nối Internet để làm mới bản quyền.</Alert>}
        <div className="muted" style={{ fontSize: 12.5 }}>
          Làm mới lần cuối: {license.lastRefreshAt ? formatDateTime(license.lastRefreshAt) : '—'} · Máy chủ: <span className="mono">{license.serverUrl}</span>
        </div>
      </Stack>
      {renewing && <RenewModal onClose={() => setRenewing(false)} />}
      {unlocking && <UnlockModal onClose={() => setUnlocking(false)} />}
    </Card>
  );
}
