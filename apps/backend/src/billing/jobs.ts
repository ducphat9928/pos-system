import { withAdmin } from '../db/pool.js';
import { createDueRenewals } from './service.js';

const EVERY_MS = 60 * 60_000;

/** Mỗi giờ: tạo hoá đơn gia hạn cho shop sắp hết hạn (7 ngày). Lỗi chỉ ghi log, lần sau chạy lại. */
export function startBillingJobs(): void {
  const run = async () => {
    try {
      const created = await withAdmin((db) => createDueRenewals(db));
      if (created.length) console.log(`[billing] tạo ${created.length} hoá đơn gia hạn`);
    } catch (err) {
      console.error('[billing] job gia hạn lỗi:', (err as Error).message);
    }
  };
  setTimeout(() => void run(), 10_000);
  setInterval(() => void run(), EVERY_MS);
}
