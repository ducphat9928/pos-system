import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, KeyRound, Lock, RefreshCw, WifiOff } from 'lucide-react';
import { Button, cx } from '@pos/ui';
import { cloudPurgeAt } from '@pos/shared-types';
import { useLicense } from '../../hooks/useLicense';
import { formatDateTime } from '../../lib/format';
import { LockedModal } from './LockedModal';
import { RenewModal } from './RenewModal';
import { UnlockModal } from './UnlockModal';
import './license.css';

/**
 * Dải thông báo hạn gói phía trên nội dung (ADMIN_PLAN mục 5.2):
 * sắp hết hạn → ân hạn → khoá mềm → khoá; kèm Gia hạn / Nhập mã mở khoá.
 * Mở app khi đang khoá mềm (chưa "Dùng tạm hôm nay") → hiện popup một lần.
 */
export function ExpiryBanner() {
  const { license, refresh } = useLicense();
  const [checking, setChecking] = useState(false);
  const [modal, setModal] = useState<'renew' | 'unlock' | 'locked' | null>(null);
  const [popupShown, setPopupShown] = useState(false);

  const softPending = license?.status === 'active' && license.phase === 'soft_locked' && !license.canSell;
  useEffect(() => {
    if (softPending && !popupShown) {
      setPopupShown(true);
      setModal('locked');
    }
  }, [softPending, popupShown]);

  if (license?.status !== 'active') return null;
  const { phase, daysLeft, unlockUntil, softBypassToday, offline } = license;

  // Bắt buộc lên mạng xác thực định kỳ (chế độ mạng của shop) — ưu tiên báo trước các giai đoạn hạn gói
  if (offline && (offline.exceeded || offline.daysLeft <= 2) && !unlockUntil) {
    const retry = async () => {
      setChecking(true);
      try {
        await refresh();
      } catch {
        /* vẫn chưa có mạng — dải thông báo giữ nguyên */
      } finally {
        setChecking(false);
      }
    };
    return (
      <div className={cx('expiry-banner', offline.exceeded ? 'expiry-banner--danger' : 'expiry-banner--warning')} role="status">
        <WifiOff size={17} />
        <span className="expiry-banner__text">
          {offline.exceeded
            ? `Máy đã quá ${offline.maxDays} ngày chưa kết nối Internet — đã khoá tạo đơn mới. Kết nối mạng rồi bấm “Kiểm tra lại”.`
            : `Còn ${Math.max(offline.daysLeft, 0)} ngày phải kết nối Internet để xác thực (bắt buộc mỗi ${offline.maxDays} ngày) — bật mạng vài giây là đủ.`}
        </span>
        <Button size="sm" variant="primary" icon={RefreshCw} loading={checking} onClick={() => void retry()}>
          Kiểm tra lại
        </Button>
      </div>
    );
  }

  let tone: 'warning' | 'danger' | 'info';
  let Icon = AlertTriangle;
  let text: string;
  if (unlockUntil && !['ok', 'expiring'].includes(phase)) {
    tone = 'info';
    Icon = KeyRound;
    text = `Đang dùng mã mở khoá khẩn cấp đến ${formatDateTime(unlockUntil)}. Gia hạn để không bị khoá lại.`;
  } else if (phase === 'expiring' && license.claims.plan?.isTrial) {
    // Dùng thử chỉ 7 ngày — luôn trong khoảng nhắc gia hạn → báo nhẹ nhàng số ngày còn lại
    tone = 'info';
    Icon = Clock;
    text = daysLeft === 0 ? 'Hôm nay là ngày dùng thử cuối — gia hạn để bán tiếp.' : `Đang dùng thử miễn phí — còn ${daysLeft} ngày.`;
  } else if (phase === 'expiring') {
    tone = 'warning';
    Icon = Clock;
    text = daysLeft === 0 ? 'Gói cước hết hạn hôm nay.' : `Gói cước còn ${daysLeft} ngày nữa hết hạn.`;
  } else if (phase === 'grace') {
    tone = 'warning';
    text = `Gói cước đã hết hạn ${Math.abs(daysLeft ?? 0)} ngày — đang trong thời gian ân hạn, vẫn bán hàng bình thường.`;
  } else if (phase === 'soft_locked') {
    tone = 'danger';
    Icon = Lock;
    text = softBypassToday
      ? 'Gói cước đã quá hạn — đang dùng tạm đến hết hôm nay.'
      : 'Gói cước đã quá hạn — đang khoá mềm. Gia hạn hoặc “Dùng tạm hôm nay” để bán hàng.';
  } else if (phase === 'suspended' || phase === 'archived') {
    tone = 'danger';
    Icon = Lock;
    const purgeAt = cloudPurgeAt(license.claims.periodEnd);
    text =
      'Gói cước đã hết hạn — đã khoá tạo đơn mới và in hoá đơn. Vẫn xem lịch sử, xuất Excel, sổ thu chi được.' +
      (purgeAt ? ` Dữ liệu trên cloud được bảo lưu đến ${purgeAt.toLocaleDateString('vi-VN')}, gia hạn trước ngày này để giữ lại.` : '');
  } else {
    return null;
  }

  return (
    <>
      <div className={cx('expiry-banner', `expiry-banner--${tone}`)} role="status">
        <Icon size={17} />
        <span className="expiry-banner__text">{text}</span>
        {phase === 'soft_locked' && !softBypassToday && !unlockUntil && (
          <Button size="sm" onClick={() => setModal('locked')}>
            Dùng tạm hôm nay
          </Button>
        )}
        {['soft_locked', 'suspended', 'archived'].includes(phase) && !unlockUntil && (
          <Button size="sm" icon={KeyRound} onClick={() => setModal('unlock')}>
            Nhập mã mở khoá
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={() => setModal('renew')}>
          Gia hạn
        </Button>
      </div>
      {modal === 'renew' && <RenewModal onClose={() => setModal(null)} />}
      {modal === 'unlock' && <UnlockModal onClose={() => setModal(null)} />}
      {modal === 'locked' && <LockedModal onClose={() => setModal(null)} />}
    </>
  );
}
