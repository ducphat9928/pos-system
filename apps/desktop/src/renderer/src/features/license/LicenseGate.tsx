import type { ReactNode } from 'react';
import { useLicense } from '../../hooks/useLicense';
import { ActivationScreen } from './ActivationScreen';

/**
 * Chưa kích hoạt / bị thu hồi → màn Kích hoạt. Đã kích hoạt → app bình thường
 * (kể cả khi hết hạn: việc khoá tính năng theo giai đoạn làm ở bước D2, không chặn cả app).
 */
export function LicenseGate({ children }: { children: ReactNode }) {
  const { license } = useLicense();
  if (!license) return null;
  if (license.status !== 'active') return <ActivationScreen />;
  return <>{children}</>;
}
