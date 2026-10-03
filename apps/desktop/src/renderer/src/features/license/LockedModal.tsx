import { useState } from 'react';
import { CreditCard, KeyRound, Lock, TimerReset } from 'lucide-react';
import { PHASE_DAYS } from '@pos/shared-types';
import { Button, Modal, Stack } from '@pos/ui';
import { formatDateTime } from '../../lib/format';
import { useLicense } from '../../hooks/useLicense';
import { RenewModal } from './RenewModal';
import { UnlockModal } from './UnlockModal';
import './license.css';

/**
 * Báo gói cước đang khoá (mở app khi khoá mềm, hoặc bắt đầu đơn mới khi đang khoá).
 * Khoá mềm có thêm "Dùng tạm hôm nay"; luôn có Gia hạn và Nhập mã mở khoá.
 */
export function LockedModal({ reason, onClose }: { reason?: string; onClose: () => void }) {
  const { license, softLockToday } = useLicense();
  const [sub, setSub] = useState<'renew' | 'unlock' | null>(null);
  const [busy, setBusy] = useState(false);
  if (license?.status !== 'active') return null;
  const soft = license.phase === 'soft_locked';
  const lockBase = license.claims.lockFrom ?? license.claims.periodEnd;
  const hardLockAt = lockBase ? new Date(Date.parse(lockBase) + PHASE_DAYS.suspendAfter * 86_400_000).toISOString() : null;

  const useToday = async () => {
    setBusy(true);
    try {
      await softLockToday();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (sub === 'renew') return <RenewModal onClose={onClose} />;
  if (sub === 'unlock') return <UnlockModal onClose={onClose} />;

  return (
    <Modal
      title="Gói cước đã quá hạn"
      size="md"
      hideHeader
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          <Button icon={KeyRound} onClick={() => setSub('unlock')}>
            Nhập mã mở khoá
          </Button>
          {soft && (
            <Button icon={TimerReset} loading={busy} onClick={() => void useToday()}>
              Dùng tạm hôm nay
            </Button>
          )}
          <Button variant="primary" icon={CreditCard} onClick={() => setSub('renew')}>
            Gia hạn ngay
          </Button>
        </>
      }
    >
      <div className="locked">
        <div className={soft ? 'locked__icon locked__icon--soft' : 'locked__icon'}>
          <Lock size={26} />
        </div>
        <Stack gap={6}>
          <h3>{soft ? 'Gói cước đã quá hạn' : 'Đã khoá bán hàng'}</h3>
          <p className="muted">
            {reason ??
              (soft
                ? 'Gia hạn để tiếp tục bán hàng bình thường. Cần bán gấp thì bấm “Dùng tạm hôm nay” (mỗi ngày một lần).'
                : 'Đã khoá tạo đơn mới và in hoá đơn. Bạn vẫn xem được lịch sử, xuất Excel, sổ thu chi và xử lý đơn đang chờ.')}
          </p>
          {soft && hardLockAt && (
            <p className="muted" style={{ fontSize: 12.5 }}>
              Từ {formatDateTime(hardLockAt)} máy sẽ khoá hẳn tạo đơn mới và in hoá đơn.
            </p>
          )}
        </Stack>
      </div>
    </Modal>
  );
}
