import { config } from '../config.js';
import { recordPayment } from '../billing/service.js';
import { withAdmin } from '../db/pool.js';
import { classifyDescription } from './match.js';

/** Giao dịch đã chuẩn hoá — mỗi nhà cung cấp (SePay, Casso…) có một bộ chuyển đổi riêng sang dạng này. */
export interface BankEvent {
  provider: string;
  txnId: string;
  direction: 'in' | 'out';
  amount: number;
  description: string;
  accountNumber: string | null;
  transactedAt: Date;
}

export type IngestResult =
  | { status: 'duplicate' }
  | { status: 'ignored'; reason: string }
  | { status: 'paid' | 'partial'; invoiceCode: string }
  | { status: 'pos_order'; orderCode: string }
  | { status: 'unmatched' };

/**
 * Lưu giao dịch (chống trùng theo provider + txnId) rồi gạch nợ hoá đơn INV… nếu khớp.
 * Không khớp → để matched_type = 'none' cho Admin đối soát tay.
 */
export function ingestBankEvent(e: BankEvent, raw: unknown): Promise<IngestResult> {
  return withAdmin(async (db) => {
    const ins = await db.query<{ id: string }>(
      `INSERT INTO bank_transactions (provider, txn_id, amount, description, account_number, transacted_at, raw)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (provider, txn_id) DO NOTHING RETURNING id`,
      [e.provider, e.txnId, e.amount, e.description, e.accountNumber, e.transactedAt, JSON.stringify(raw)],
    );
    const txnId = ins.rows[0]?.id;
    if (!txnId) return { status: 'duplicate' }; // webhook gửi lại cùng giao dịch

    const mark = (type: string, matchedId: string | null = null) =>
      db.query('UPDATE bank_transactions SET matched_type = $2, matched_id = $3 WHERE id = $1', [txnId, type, matchedId]);

    if (e.direction !== 'in' || e.amount <= 0) {
      await mark('ignored');
      return { status: 'ignored', reason: 'tiền ra' };
    }

    const m = classifyDescription(e.description);
    if (m.type === 'pos_order') {
      await mark('pos_order', m.code);
      return { status: 'pos_order', orderCode: m.code };
    }
    if (m.type === 'none') return { status: 'unmatched' };

    // Tiền cước phải vào đúng tài khoản nhận cước — khác tài khoản thì để Admin xem.
    if (config.BILLING_ACCOUNT_NO && e.accountNumber && e.accountNumber !== config.BILLING_ACCOUNT_NO) return { status: 'unmatched' };

    const inv = await db.query<{ id: string }>('SELECT id FROM invoices WHERE code = $1', [m.code]);
    if (!inv.rows[0]) return { status: 'unmatched' };
    const result = await recordPayment(db, inv.rows[0].id, { amount: e.amount, method: 'vietqr', bankTransactionId: txnId });
    if (result.status === 'not_open') return { status: 'unmatched' }; // hoá đơn đã trả / đã huỷ → chuyển trùng, Admin xử lý
    await mark('invoice', inv.rows[0].id);
    return { status: result.status, invoiceCode: result.invoiceCode };
  });
}
