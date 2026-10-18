/**
 * Trạng thái hết hạn của shop (ADMIN_PLAN mục 5.2, 11) — dùng chung hàm licensePhase với desktop.
 */
import { licensePhase, PHASE_DAYS, type TenantStatus } from '@pos/shared-types';
import { enqueueNotification, vnDate } from '../notify/index.js';
import type { Db } from '../db/pool.js';

const DAY = 86_400_000;

export interface HolidayWindow {
  starts_on: string; // YYYY-MM-DD (giờ VN)
  ends_on: string;
}

const vnMidnight = (d: string) => Date.parse(`${d}T00:00:00+07:00`);

/**
 * Mốc tính khoá: bắt đầu từ ngày hết hạn, cộng thêm số ngày nghỉ rơi vào khoảng
 * [mốc, mốc + 8 ngày) — để không khoá shop giữa Tết. Lặp lại vì sau khi lùi có thể chạm kỳ nghỉ kế tiếp.
 */
export function computeLockFrom(periodEnd: Date, holidays: HolidayWindow[]): Date {
  let base = periodEnd.getTime();
  const sorted = [...holidays].sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  for (const w of sorted) {
    const ws = vnMidnight(w.starts_on);
    const we = vnMidnight(w.ends_on) + DAY;
    const spanEnd = base + PHASE_DAYS.suspendAfter * DAY;
    if (we <= base || ws >= spanEnd) continue;
    base += we - Math.max(ws, base);
  }
  return new Date(base);
}

export async function loadHolidays(db: Db): Promise<HolidayWindow[]> {
  const r = await db.query<HolidayWindow>(
    `SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
     FROM holiday_windows WHERE ends_on >= current_date - 30 AND NOT disabled`,
  );
  return r.rows;
}

/** Trạng thái shop theo giai đoạn: ok/sắp hết hạn giữ nguyên trial/active. */
export function statusFor(phase: ReturnType<typeof licensePhase>, isTrial: boolean): TenantStatus {
  switch (phase) {
    case 'ok':
    case 'expiring':
      return isTrial ? 'trial' : 'active';
    case 'grace':
      return 'overdue_grace';
    default:
      return phase; // soft_locked | suspended | archived
  }
}

/** Job: tính lại trạng thái mọi shop có gói (bỏ qua shop đã nghỉ / chưa dùng). Trả về số shop đổi trạng thái. */
export async function updateTenantStatuses(db: Db, now = Date.now()): Promise<number> {
  const holidays = await loadHolidays(db);
  const rows = await db.query<{ tenant_id: string; status: TenantStatus; sub_status: 'trial' | 'active'; period_end: Date }>(
    `SELECT t.id AS tenant_id, t.status, s.status AS sub_status, s.current_period_end AS period_end
     FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled'
     WHERE t.status NOT IN ('cancelled', 'lead')`,
  );
  let changed = 0;
  for (const r of rows.rows) {
    const lockFrom = computeLockFrom(r.period_end, holidays);
    const next = statusFor(licensePhase(lockFrom.toISOString(), now), r.sub_status === 'trial');
    if (next !== r.status) {
      await db.query('UPDATE tenants SET status = $2 WHERE id = $1', [r.tenant_id, next]);
      await db.query("INSERT INTO audit_logs (action, entity, entity_id, data) VALUES ('tenant.status_auto', 'tenant', $1, $2)", [
        r.tenant_id,
        JSON.stringify({ from: r.status, to: next }),
      ]);
      const label: Partial<Record<TenantStatus, string>> = { overdue_grace: 'đang ân hạn', soft_locked: 'đã khoá mềm', suspended: 'đã khoá bán hàng' };
      if (label[next]) {
        await enqueueNotification(db, {
          tenantId: r.tenant_id,
          template: 'overdue',
          params: { status: label[next], period_end: vnDate(r.period_end) },
          dedupeKey: `overdue:${r.tenant_id}:${next}:${r.period_end.toISOString().slice(0, 10)}`,
        });
      }
      changed++;
    }
  }
  return changed;
}
