import { withAdmin } from '../db/pool.js';
import { updateTenantStatuses } from './expiration.js';
import { createDueRenewals } from './service.js';

const EVERY_MS = 60 * 60_000;

/**
 * Mỗi giờ: tính lại trạng thái hết hạn của shop, tạo hoá đơn gia hạn cho shop sắp hết hạn (7 ngày).
 * Lỗi chỉ ghi log, lần sau chạy lại.
 */
export function startBillingJobs(): void {
  const run = async () => {
    try {
      const changed = await withAdmin((db) => updateTenantStatuses(db));
      if (changed) console.log(`[billing] cập nhật trạng thái ${changed} shop`);
      const created = await withAdmin((db) => createDueRenewals(db));
      if (created.length) console.log(`[billing] tạo ${created.length} hoá đơn gia hạn`);
    } catch (err) {
      console.error('[billing] job lỗi:', (err as Error).message);
    }
  };
  setTimeout(() => void run(), 10_000);
  setInterval(() => void run(), EVERY_MS);
}
