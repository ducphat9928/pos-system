/**
 * Nghiệp vụ hoá đơn cước (docs/ADMIN_PLAN.md mục 5.1, 5.4). Mọi hàm nhận `db` đang trong transaction.
 */
import { config } from '../config.js';
import type { Db } from '../db/pool.js';
import { HttpError } from '../http/errors.js';
import { notifyTenant } from '../realtime/notify.js';
import { enqueueNotification, vnDate } from '../notify/index.js';
import { restoreTenant } from './archive.js';

export type BillingCycle = 'monthly' | 'semiannual' | 'yearly';
export const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, semiannual: 6, yearly: 12 };
export const CYCLE_LABEL: Record<BillingCycle, string> = { monthly: '1 tháng', semiannual: '6 tháng', yearly: '12 tháng' };

/** Hạn thanh toán của hoá đơn đăng ký mới / đổi gói. */
const NEW_INVOICE_DUE_DAYS = 3;
/** Gia hạn khi đã quá hạn hơn số ngày này (đã bị khoá cứng) → kỳ mới tính từ ngày trả, không từ hạn cũ. */
const RESTART_AFTER_DAYS = 8;
const DAY = 86_400_000;

export interface PaymentInfo {
  bankBin: string;
  accountNo: string;
  accountName: string;
  amount: number;
  /** Nội dung chuyển khoản = mã hoá đơn. */
  description: string;
}

export function billingBank(): { bankBin: string; accountNo: string; accountName: string } | null {
  if (!config.BILLING_BANK_BIN || !config.BILLING_ACCOUNT_NO) return null;
  return { bankBin: config.BILLING_BANK_BIN, accountNo: config.BILLING_ACCOUNT_NO, accountName: config.BILLING_ACCOUNT_NAME };
}

export function paymentInfo(inv: { code: string; total: number; paid_amount: number; status: string }): PaymentInfo | null {
  const bank = billingBank();
  if (!bank || inv.status !== 'open') return null;
  return { ...bank, amount: inv.total - inv.paid_amount, description: inv.code };
}

async function nextInvoiceCode(db: Db): Promise<string> {
  const r = await db.query<{ code: string }>(
    `SELECT 'INV' || to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYMM') || lpad(nextval('invoice_seq')::text, 5, '0') AS code`,
  );
  return r.rows[0]!.code;
}

interface PlanRow {
  id: string;
  code: string;
  name: string;
  price_monthly: number;
  price_semiannual: number;
  price_yearly: number;
}

function priceOf(plan: PlanRow, cycle: BillingCycle): number {
  return cycle === 'monthly' ? plan.price_monthly : cycle === 'semiannual' ? plan.price_semiannual : plan.price_yearly;
}

interface LiveSub {
  id: string;
  plan_id: string;
  billing_cycle: BillingCycle;
  price: number;
  status: 'trial' | 'active';
  current_period_start: Date;
  current_period_end: Date;
}

async function liveSubscription(db: Db, tenantId: string, lock = false): Promise<LiveSub | undefined> {
  const r = await db.query<LiveSub>(
    `SELECT id, plan_id, billing_cycle, price, status, current_period_start, current_period_end
     FROM subscriptions WHERE tenant_id = $1 AND status <> 'cancelled' ${lock ? 'FOR UPDATE' : ''}`,
    [tenantId],
  );
  return r.rows[0];
}

export async function openSubscriptionInvoice(db: Db, tenantId: string): Promise<{ id: string; code: string } | undefined> {
  const r = await db.query<{ id: string; code: string }>(
    `SELECT i.id, i.code FROM invoices i
     WHERE i.tenant_id = $1 AND i.status = 'open'
       AND EXISTS (SELECT 1 FROM invoice_items it WHERE it.invoice_id = i.id AND it.type = 'subscription')
     ORDER BY i.created_at DESC LIMIT 1`,
    [tenantId],
  );
  return r.rows[0];
}

/**
 * Tạo hoá đơn đăng ký / gia hạn / đổi gói.
 * Đổi gói khi đang có kỳ ĐÃ TRẢ TIỀN còn hạn → trừ phần tiền chưa dùng (theo số ngày còn lại).
 * Mỗi shop chỉ có một hoá đơn gói đang mở.
 */
export async function createSubscriptionInvoice(
  db: Db,
  opts: { tenantId: string; planId: string; cycle: BillingCycle; source: 'admin' | 'auto' | 'pos'; createdBy?: string | null },
): Promise<string> {
  const existing = await openSubscriptionInvoice(db, opts.tenantId);
  if (existing) {
    if (opts.source === 'admin') throw new HttpError(409, `Shop đang có hoá đơn gói chưa thanh toán (${existing.code}) — thu tiền hoặc huỷ trước`);
    return existing.id; // desktop bấm "Gia hạn" nhiều lần / job chạy lại → dùng lại hoá đơn cũ
  }

  const plan = (await db.query<PlanRow>('SELECT id, code, name, price_monthly, price_semiannual, price_yearly FROM plans WHERE id = $1', [opts.planId]))
    .rows[0];
  if (!plan) throw new HttpError(404, 'Không tìm thấy gói cước');
  const price = priceOf(plan, opts.cycle);

  const live = await liveSubscription(db, opts.tenantId);
  const now = Date.now();
  const sameTerms = live && live.plan_id === plan.id && live.billing_cycle === opts.cycle;
  const isRenewal = live?.status === 'active' && sameTerms;

  // Đổi gói/chu kỳ giữa kỳ đã trả tiền → hoàn phần chưa dùng bằng cách giảm trừ (làm tròn xuống nghìn).
  let credit = 0;
  let creditNote: string | null = null;
  if (live?.status === 'active' && !sameTerms && live.current_period_end.getTime() > now) {
    const total = live.current_period_end.getTime() - live.current_period_start.getTime();
    const remain = live.current_period_end.getTime() - now;
    credit = Math.min(price, Math.floor((live.price * remain) / total / 1000) * 1000);
    if (credit > 0) creditNote = `Trừ ${credit.toLocaleString('vi-VN')}đ tiền gói cũ chưa dùng (${Math.ceil(remain / DAY)} ngày)`;
  }

  const due = isRenewal ? live.current_period_end : new Date(now + NEW_INVOICE_DUE_DAYS * DAY);
  const code = await nextInvoiceCode(db);
  const inv = await db.query<{ id: string }>(
    `INSERT INTO invoices (code, tenant_id, source, subtotal, discount, total, due_date, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [code, opts.tenantId, opts.source, price, credit, price - credit, due, creditNote, opts.createdBy ?? null],
  );
  const id = inv.rows[0]!.id;
  await db.query(
    `INSERT INTO invoice_items (invoice_id, type, description, qty, unit_price, amount, plan_id, billing_cycle)
     VALUES ($1, 'subscription', $2, 1, $3, $3, $4, $5)`,
    [id, `${isRenewal ? 'Gia hạn' : 'Đăng ký'} gói ${plan.name} · ${CYCLE_LABEL[opts.cycle]}`, price, plan.id, opts.cycle],
  );
  // Tiền gói cũ còn lại đủ trả gói mới (tổng 0đ) → không có gì để thu, áp gói ngay.
  if (price - credit === 0) {
    await db.query("UPDATE invoices SET status = 'paid', paid_at = now() WHERE id = $1", [id]);
    await applySubscription(db, opts.tenantId, plan.id, opts.cycle, price);
  }
  return id;
}

export interface InvoiceLine {
  type: 'device_sale' | 'service' | 'other';
  description: string;
  qty: number;
  unitPrice: number;
}

/** Hoá đơn tay (bán thiết bị, phí sửa chữa / lắp đặt) — thu qua VietQR / tiền mặt như hoá đơn cước. */
export async function createInvoice(
  db: Db,
  opts: { tenantId: string; lines: InvoiceLine[]; dueDays?: number; note?: string | null; createdBy?: string | null; source?: 'admin' | 'auto' },
): Promise<{ id: string; code: string; total: number }> {
  if (!opts.lines.length) throw new HttpError(400, 'Hoá đơn phải có ít nhất một dòng');
  const total = opts.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const code = await nextInvoiceCode(db);
  const inv = await db.query<{ id: string }>(
    `INSERT INTO invoices (code, tenant_id, source, subtotal, discount, total, due_date, note, created_by)
     VALUES ($1, $2, $7, $3, 0, $3, now() + make_interval(days => $4), $5, $6) RETURNING id`,
    [code, opts.tenantId, total, opts.dueDays ?? NEW_INVOICE_DUE_DAYS, opts.note ?? null, opts.createdBy ?? null, opts.source ?? 'admin'],
  );
  const id = inv.rows[0]!.id;
  for (const l of opts.lines) {
    await db.query('INSERT INTO invoice_items (invoice_id, type, description, qty, unit_price, amount) VALUES ($1, $2, $3, $4, $5, $6)', [
      id,
      l.type,
      l.description,
      l.qty,
      l.unitPrice,
      l.qty * l.unitPrice,
    ]);
  }
  if (total === 0) await db.query("UPDATE invoices SET status = 'paid', paid_at = now() WHERE id = $1", [id]); // tặng máy
  return { id, code, total };
}

/** Áp gói khi hoá đơn đã thu đủ. */
async function applySubscription(db: Db, tenantId: string, planId: string, cycle: BillingCycle, price: number): Promise<void> {
  const live = await liveSubscription(db, tenantId, true);
  const now = Date.now();
  const months = CYCLE_MONTHS[cycle];

  // Cùng gói, đang trả tiền, chưa quá hạn lâu → nối tiếp từ ngày hết hạn cũ (trả muộn không được lợi).
  // Dùng thử / đổi gói / quá hạn lâu → kỳ mới bắt đầu từ bây giờ.
  const continues =
    live?.status === 'active' &&
    live.plan_id === planId &&
    live.billing_cycle === cycle &&
    live.current_period_end.getTime() > now - RESTART_AFTER_DAYS * DAY;
  const start = continues ? live.current_period_end : new Date(now);

  if (live) {
    await db.query(
      `UPDATE subscriptions SET plan_id = $2, billing_cycle = $3, price = $4, status = 'active',
         current_period_start = $5, current_period_end = $5::timestamptz + make_interval(months => $6)
       WHERE id = $1`,
      [live.id, planId, cycle, price, start, months],
    );
  } else {
    await db.query(
      `INSERT INTO subscriptions (tenant_id, plan_id, billing_cycle, price, status, current_period_start, current_period_end)
       VALUES ($1, $2, $3, $4, 'active', $5, $5::timestamptz + make_interval(months => $6))`,
      [tenantId, planId, cycle, price, start, months],
    );
  }
  await db.query("UPDATE tenants SET status = 'active' WHERE id = $1 AND status <> 'cancelled'", [tenantId]);
  await restoreTenant(db, tenantId); // shop từng bị lưu trữ lạnh quay lại → khôi phục dữ liệu cloud
  await notifyTenant(db, tenantId, 'license'); // máy POS làm mới license ngay → mở khoá không cần chờ
}

export type PaymentResult = { status: 'paid' | 'partial'; invoiceCode: string; remaining: number } | { status: 'not_open'; invoiceCode: string };

/**
 * Ghi nhận một khoản thu vào hoá đơn. Đủ tiền → chuyển 'paid' và áp gói cước.
 * Thừa tiền vẫn ghi đúng số đã nhận (Admin xử lý phần thừa thủ công).
 */
export async function recordPayment(
  db: Db,
  invoiceId: string,
  p: { amount: number; method: 'vietqr' | 'cash' | 'bank_manual'; bankTransactionId?: string | null; recordedBy?: string | null; note?: string | null },
): Promise<PaymentResult> {
  const r = await db.query<{ id: string; code: string; tenant_id: string; status: string; total: number; paid_amount: number }>(
    'SELECT id, code, tenant_id, status, total, paid_amount FROM invoices WHERE id = $1 FOR UPDATE',
    [invoiceId],
  );
  const inv = r.rows[0];
  if (!inv) throw new HttpError(404, 'Không tìm thấy hoá đơn');
  if (inv.status !== 'open') return { status: 'not_open', invoiceCode: inv.code };
  if (!Number.isInteger(p.amount) || p.amount <= 0) throw new HttpError(400, 'Số tiền phải lớn hơn 0');

  await db.query(
    `INSERT INTO billing_payments (invoice_id, method, amount, bank_transaction_id, recorded_by, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [inv.id, p.method, p.amount, p.bankTransactionId ?? null, p.recordedBy ?? null, p.note ?? null],
  );
  const paid = inv.paid_amount + p.amount;
  if (paid < inv.total) {
    await db.query('UPDATE invoices SET paid_amount = $2 WHERE id = $1', [inv.id, paid]);
    return { status: 'partial', invoiceCode: inv.code, remaining: inv.total - paid };
  }

  await db.query("UPDATE invoices SET paid_amount = $2, status = 'paid', paid_at = now() WHERE id = $1", [inv.id, paid]);
  const items = await db.query<{ plan_id: string; billing_cycle: BillingCycle; unit_price: number }>(
    "SELECT plan_id, billing_cycle, unit_price FROM invoice_items WHERE invoice_id = $1 AND type = 'subscription'",
    [inv.id],
  );
  for (const it of items.rows) await applySubscription(db, inv.tenant_id, it.plan_id, it.billing_cycle, it.unit_price);
  const sub = await db.query<{ current_period_end: Date }>(
    "SELECT current_period_end FROM subscriptions WHERE tenant_id = $1 AND status <> 'cancelled'",
    [inv.tenant_id],
  );
  await enqueueNotification(db, {
    tenantId: inv.tenant_id,
    template: 'payment_thanks',
    params: { invoice_code: inv.code, amount: paid, period_end: sub.rows[0] ? vnDate(sub.rows[0].current_period_end) : '—' },
    dedupeKey: `paid:${inv.id}`,
  });
  return { status: 'paid', invoiceCode: inv.code, remaining: 0 };
}

export async function voidInvoice(db: Db, invoiceId: string): Promise<void> {
  const r = await db.query("UPDATE invoices SET status = 'void' WHERE id = $1 AND status = 'open' AND paid_amount = 0", [invoiceId]);
  if (!r.rowCount) throw new HttpError(409, 'Chỉ huỷ được hoá đơn đang mở và chưa thu tiền');
}

/**
 * Tạo sẵn hoá đơn gia hạn cho shop sắp hết hạn trong 7 ngày (gói đang trả tiền, chưa có hoá đơn mở).
 * Chạy định kỳ — gọi lại nhiều lần không tạo trùng.
 */
export async function createDueRenewals(db: Db): Promise<string[]> {
  const due = await db.query<{ tenant_id: string; plan_id: string; billing_cycle: BillingCycle }>(
    `SELECT s.tenant_id, s.plan_id, s.billing_cycle FROM subscriptions s JOIN tenants t ON t.id = s.tenant_id
     WHERE s.status = 'active' AND t.status <> 'cancelled'
       AND s.current_period_end < now() + interval '7 days'
       AND s.current_period_end > now() - interval '${RESTART_AFTER_DAYS} days'`,
  );
  const created: string[] = [];
  for (const s of due.rows) {
    if (await openSubscriptionInvoice(db, s.tenant_id)) continue;
    const id = await createSubscriptionInvoice(db, { tenantId: s.tenant_id, planId: s.plan_id, cycle: s.billing_cycle, source: 'auto' });
    created.push(id);
    const inv = (await db.query<{ code: string; total: number; due_date: Date }>('SELECT code, total, due_date FROM invoices WHERE id = $1', [id])).rows[0]!;
    await enqueueNotification(db, {
      tenantId: s.tenant_id,
      template: 'renewal_reminder',
      params: { invoice_code: inv.code, amount: inv.total, due_date: vnDate(inv.due_date) },
      dedupeKey: `renew:${id}`,
    });
  }
  return created;
}
