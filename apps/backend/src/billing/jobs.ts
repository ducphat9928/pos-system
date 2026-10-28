import { createDueBankBills } from '../bank/billing.js';
import { withAdmin } from '../db/pool.js';
import { runArchiveJob } from './archive.js';
import { updateTenantStatuses } from './expiration.js';
import { createDueRenewals } from './service.js';
import { syncVnHolidays } from './vn-holidays.js';

const EVERY_MS = 60 * 60_000;

/**
 * Mỗi giờ: thêm lễ Việt Nam năm nay / năm sau nếu chưa có, tính lại trạng thái hết hạn của shop, tạo hoá đơn gia hạn cho shop sắp hết hạn (7 ngày),
 * chốt phí kết nối ngân hàng / loa đọc tiền của tháng trước, lưu trữ lạnh dữ liệu cloud của shop `archived`.
 * Lỗi chỉ ghi log, lần sau chạy lại.
 */
export function startBillingJobs(): void {
  const run = async () => {
    try {
      const added = await withAdmin((db) => syncVnHolidays(db));
      if (added) console.log(`[billing] thêm ${added} kỳ nghỉ lễ Việt Nam`);
      const changed = await withAdmin((db) => updateTenantStatuses(db));
      if (changed) console.log(`[billing] cập nhật trạng thái ${changed} shop`);
      const created = await withAdmin((db) => createDueRenewals(db));
      if (created.length) console.log(`[billing] tạo ${created.length} hoá đơn gia hạn`);
      const bankBills = await withAdmin((db) => createDueBankBills(db));
      if (bankBills.length) console.log(`[billing] tạo ${bankBills.length} hoá đơn phí loa đọc tiền`);
      const arc = await withAdmin((db) => runArchiveJob(db));
      if (arc.archived || arc.purged) console.log(`[billing] lưu trữ ${arc.archived} shop, xoá ${arc.purged} bản lưu quá hạn`);
    } catch (err) {
      console.error('[billing] job lỗi:', (err as Error).message);
    }
  };
  setTimeout(() => void run(), 10_000);
  setInterval(() => void run(), EVERY_MS);
}
