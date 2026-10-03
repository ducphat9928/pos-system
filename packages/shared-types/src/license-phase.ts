/**
 * Giai đoạn hết hạn của license theo mốc đã chốt (docs/ADMIN_PLAN.md mục 5.2):
 *   còn > 7 ngày        → ok
 *   H−7 → H             → expiring       (nhắc gia hạn)
 *   H   → H+3 (hết ngày) → grace          (ân hạn, bán bình thường)
 *   H+4 → H+7           → soft_locked    (pop-up, "Dùng tạm hôm nay")
 *   từ H+8              → suspended      (khoá tạo đơn & in bill)
 *   từ H+180            → archived
 * Hàm thuần — dùng chung desktop (tính offline) và backend (job hằng ngày, bước D2).
 */
export type LicensePhase = 'ok' | 'expiring' | 'grace' | 'soft_locked' | 'suspended' | 'archived';

const DAY = 86_400_000;

export const PHASE_DAYS = {
  remindBefore: 7,
  softLockAfter: 4,
  suspendAfter: 8,
  archiveAfter: 180,
} as const;

export function licensePhase(periodEndIso: string | null, now: number): LicensePhase {
  if (!periodEndIso) return 'suspended';
  const end = Date.parse(periodEndIso);
  if (Number.isNaN(end)) return 'suspended';
  const since = now - end; // âm = còn hạn
  if (since < -PHASE_DAYS.remindBefore * DAY) return 'ok';
  if (since < 0) return 'expiring';
  if (since < PHASE_DAYS.softLockAfter * DAY) return 'grace';
  if (since < PHASE_DAYS.suspendAfter * DAY) return 'soft_locked';
  if (since < PHASE_DAYS.archiveAfter * DAY) return 'suspended';
  return 'archived';
}

/** Số ngày còn lại đến hạn (âm = đã quá hạn), làm tròn lên. */
export function daysUntil(periodEndIso: string | null, now: number): number | null {
  if (!periodEndIso) return null;
  return Math.ceil((Date.parse(periodEndIso) - now) / DAY);
}
