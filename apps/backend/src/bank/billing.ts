/**
 * Thu phí dịch vụ kết nối ngân hàng + loa đọc tiền của từng shop (migration 043). Admin chọn chế độ:
 * - monthly: trọn gói mỗi tháng có dùng (webhook đang bật hoặc có tiền vào trong tháng)
 * - per_use: mỗi giao dịch tiền vào = một lượt (một dòng pos_bank_events — SePay gửi lại cùng giao dịch không tính thêm,
 *   shop nhiều máy cùng đọc vẫn một lượt) × đơn giá
 * Trả sau: tháng đã qua (giờ Việt Nam) được chốt một lần thành hoá đơn INV… (bank_addon_bills chống trùng).
 * Đổi chế độ khi đã có cài đặt → áp từ tháng sau; đổi đơn giá → áp ngay cho tháng chưa chốt.
 * Mọi hàm nhận `db` đang trong transaction ngữ cảnh admin.
 */
import type { Db } from '../db/pool.js';
import { createInvoice } from '../billing/service.js';

export type BankBillingMode = 'monthly' | 'per_use';

/** Hạn thanh toán hoá đơn phí loa. */
const DUE_DAYS = 7;

const VN_MONTH = "date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
/** Khoảng thời gian [đầu, cuối) của tháng $2 (ngày 1, giờ VN). */
const IN_MONTH = "created_at >= ($2::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AND created_at < ($2::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'";

interface BillingRow {
  mode: BankBillingMode;
  monthly_fee: number;
  per_use_fee: number;
  next_mode: BankBillingMode | null;
  next_from: string | null;
  created_at: Date;
}

export interface BankBillingInfo {
  /** null = Admin chưa đặt — không thu phí. */
  mode: BankBillingMode | null;
  monthlyFee: number;
  perUseFee: number;
  /** Chế độ đã hẹn đổi + tháng bắt đầu áp (YYYY-MM-01). */
  nextMode: BankBillingMode | null;
  nextFrom: string | null;
  /** Tháng hiện tại (giờ VN): số lượt tiền vào và số tiền dự kiến nếu chốt bây giờ. */
  month: string;
  uses: number;
  estimate: number;
}

const modeFor = (row: BillingRow, month: string): BankBillingMode => (row.next_from && row.next_from <= month ? row.next_mode! : row.mode);

async function readRow(db: Db, tenantId: string, lock = false): Promise<BillingRow | undefined> {
  const r = await db.query<BillingRow>(
    `SELECT mode, monthly_fee::int, per_use_fee::int, next_mode, next_from::text, created_at
     FROM tenant_bank_billing WHERE tenant_id = $1${lock ? ' FOR UPDATE' : ''}`,
    [tenantId],
  );
  return r.rows[0];
}

async function currentMonth(db: Db): Promise<string> {
  return (await db.query<{ m: string }>(`SELECT ${VN_MONTH}::text AS m`)).rows[0]!.m;
}

async function prevMonth(db: Db): Promise<string> {
  return (await db.query<{ m: string }>(`SELECT (${VN_MONTH} - interval '1 month')::date::text AS m`)).rows[0]!.m;
}

async function countUses(db: Db, tenantId: string, month: string): Promise<number> {
  const r = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pos_bank_events WHERE tenant_id = $1 AND ${IN_MONTH}`, [tenantId, month]);
  return r.rows[0]!.n;
}

/** Số tiền của tháng `month` theo cài đặt hiện tại: [số lượng, đơn giá]; 0 lượng = không thu. */
async function charge(db: Db, tenantId: string, row: BillingRow, month: string): Promise<{ mode: BankBillingMode; uses: number; qty: number; unitPrice: number }> {
  const mode = modeFor(row, month);
  const uses = await countUses(db, tenantId, month);
  if (mode === 'per_use') return { mode, uses, qty: uses, unitPrice: row.per_use_fee };
  const t = await db.query<{ cancelled: boolean; webhook: boolean }>(
    `SELECT t.status = 'cancelled' AS cancelled, EXISTS (SELECT 1 FROM tenant_bank_webhooks w WHERE w.tenant_id = t.id) AS webhook
     FROM tenants t WHERE t.id = $1`,
    [tenantId],
  );
  const used = !t.rows[0]?.cancelled && (uses > 0 || !!t.rows[0]?.webhook);
  return { mode, uses, qty: used ? 1 : 0, unitPrice: row.monthly_fee };
}

export async function getBankBilling(db: Db, tenantId: string): Promise<BankBillingInfo> {
  const month = await currentMonth(db);
  const row = await readRow(db, tenantId);
  if (!row) return { mode: null, monthlyFee: 0, perUseFee: 0, nextMode: null, nextFrom: null, month, uses: await countUses(db, tenantId, month), estimate: 0 };
  const c = await charge(db, tenantId, row, month);
  // Hẹn đổi đã tới tháng hiện tại nhưng job chưa kịp chốt tháng trước → coi như đã áp
  const pendingLater = row.next_from && row.next_from > month;
  return {
    mode: c.mode,
    monthlyFee: row.monthly_fee,
    perUseFee: row.per_use_fee,
    nextMode: pendingLater ? row.next_mode : null,
    nextFrom: pendingLater ? row.next_from : null,
    month,
    uses: c.uses,
    estimate: c.qty * c.unitPrice,
  };
}

/**
 * Chốt tháng `month` (YYYY-MM-01) của một shop thành hoá đơn. Gọi lại không tạo trùng.
 * Xong thì áp chế độ đã hẹn cho tháng sau. Trả mã hoá đơn mới, hoặc null nếu không phát sinh / đã chốt.
 */
export async function closeBankAddonMonth(db: Db, tenantId: string, month: string): Promise<string | null> {
  const row = await readRow(db, tenantId, true);
  if (!row) return null;
  const startsAfter = (await db.query<{ after: boolean }>("SELECT $1::timestamptz >= ($2::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS after", [row.created_at, month])).rows[0]!.after;
  let code: string | null = null;
  if (!startsAfter) {
    const c = await charge(db, tenantId, row, month);
    const ins = await db.query(
      `INSERT INTO bank_addon_bills (tenant_id, month, mode, uses, unit_price) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, month) DO NOTHING`,
      [tenantId, month, c.mode, c.uses, c.unitPrice],
    );
    if (ins.rowCount && c.qty > 0 && c.unitPrice > 0) {
      const label = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
      const inv = await createInvoice(db, {
        tenantId,
        source: 'auto',
        dueDays: DUE_DAYS,
        lines: [
          {
            type: 'service',
            description:
              c.mode === 'per_use'
                ? `Kết nối ngân hàng & loa đọc tiền tháng ${label} — theo lượt (${c.uses.toLocaleString('vi-VN')} giao dịch tiền vào)`
                : `Kết nối ngân hàng & loa đọc tiền tháng ${label} — trọn gói tháng`,
            qty: c.qty,
            unitPrice: c.unitPrice,
          },
        ],
      });
      await db.query('UPDATE bank_addon_bills SET invoice_id = $3 WHERE tenant_id = $1 AND month = $2', [tenantId, month, inv.id]);
      code = inv.code;
    }
  }
  await db.query(
    `UPDATE tenant_bank_billing SET mode = next_mode, next_mode = NULL, next_from = NULL
     WHERE tenant_id = $1 AND next_from <= ($2::date + interval '1 month')::date`,
    [tenantId, month],
  );
  return code;
}

/** Job: chốt tháng trước cho mọi shop có cài đặt thu phí. */
export async function createDueBankBills(db: Db): Promise<string[]> {
  const month = await prevMonth(db);
  const r = await db.query<{ tenant_id: string }>(
    'SELECT b.tenant_id FROM tenant_bank_billing b WHERE NOT EXISTS (SELECT 1 FROM bank_addon_bills x WHERE x.tenant_id = b.tenant_id AND x.month = $1)',
    [month],
  );
  const codes: string[] = [];
  for (const { tenant_id } of r.rows) {
    const code = await closeBankAddonMonth(db, tenant_id, month);
    if (code) codes.push(code);
  }
  return codes;
}

/**
 * Admin đặt chế độ / đơn giá. Chưa có cài đặt → áp ngay từ tháng này.
 * Đã có mà đổi chế độ → hẹn từ tháng sau (chọn lại chế độ đang dùng = huỷ hẹn).
 */
export async function setBankBilling(
  db: Db,
  tenantId: string,
  input: { mode: BankBillingMode; monthlyFee: number; perUseFee: number },
  adminId: string | null,
): Promise<void> {
  const exists = await readRow(db, tenantId);
  if (!exists) {
    await db.query(
      `INSERT INTO tenant_bank_billing (tenant_id, mode, monthly_fee, per_use_fee, updated_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, input.mode, input.monthlyFee, input.perUseFee, adminId],
    );
    return;
  }
  // Chốt tháng trước (nếu job chưa chạy) để lần đổi này không làm tháng đó tính theo cài đặt mới
  await closeBankAddonMonth(db, tenantId, await prevMonth(db));
  const row = (await readRow(db, tenantId, true))!;
  const month = await currentMonth(db);
  const current = modeFor(row, month);
  if (input.mode === current) {
    await db.query(
      `UPDATE tenant_bank_billing SET mode = $2, next_mode = NULL, next_from = NULL, monthly_fee = $3, per_use_fee = $4, updated_by = $5 WHERE tenant_id = $1`,
      [tenantId, current, input.monthlyFee, input.perUseFee, adminId],
    );
  } else {
    await db.query(
      `UPDATE tenant_bank_billing SET mode = $2, next_mode = $3, next_from = ($6::date + interval '1 month')::date,
         monthly_fee = $4, per_use_fee = $5, updated_by = $7 WHERE tenant_id = $1`,
      [tenantId, current, input.mode, input.monthlyFee, input.perUseFee, month, adminId],
    );
  }
}

/** Admin tắt thu phí: chốt tháng trước rồi bỏ cài đặt — tháng đang dùng dở không thu. */
export async function deleteBankBilling(db: Db, tenantId: string): Promise<void> {
  await closeBankAddonMonth(db, tenantId, await prevMonth(db));
  await db.query('DELETE FROM tenant_bank_billing WHERE tenant_id = $1', [tenantId]);
}
