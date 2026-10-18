/**
 * Admin: đăng ký gói cho shop, hoá đơn cước, ghi nhận tiền, đối soát giao dịch ngân hàng.
 */
import { Router } from 'express';
import { z } from 'zod';
import { billingBank, createSubscriptionInvoice, paymentInfo, recordPayment, voidInvoice } from '../billing/service.js';
import { withAdmin, type Db } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { offsetParam, setTotal } from '../http/paging.js';
import { audit } from './audit.js';

export const billingRouter = Router();
// Kỹ thuật viên chỉ dùng API thiết bị (devices.ts, device-photos.ts)
billingRouter.use(requireAdmin('super_admin'));

const INVOICE_COLS = `i.id, i.code, i.tenant_id AS "tenantId", t.name AS "tenantName", t.code AS "tenantCode",
  i.status, i.source, i.subtotal, i.discount, i.total, i.paid_amount AS "paidAmount",
  i.due_date AS "dueDate", i.paid_at AS "paidAt", i.note, i.created_at AS "createdAt"`;

async function invoiceDetail(db: Db, id: string) {
  const r = await db.query(`SELECT ${INVOICE_COLS} FROM invoices i JOIN tenants t ON t.id = i.tenant_id WHERE i.id = $1`, [id]);
  const inv = r.rows[0];
  if (!inv) throw notFound('Không tìm thấy hoá đơn');
  const items = await db.query(
    `SELECT id, type, description, qty, unit_price AS "unitPrice", amount, billing_cycle AS "billingCycle"
     FROM invoice_items WHERE invoice_id = $1 ORDER BY created_at`,
    [id],
  );
  const payments = await db.query(
    `SELECT p.id, p.method, p.amount, p.received_at AS "receivedAt", p.note, a.name AS "recordedBy", b.txn_id AS "bankTxnId"
     FROM billing_payments p LEFT JOIN admin_users a ON a.id = p.recorded_by LEFT JOIN bank_transactions b ON b.id = p.bank_transaction_id
     WHERE p.invoice_id = $1 ORDER BY p.received_at`,
    [id],
  );
  return {
    ...inv,
    items: items.rows,
    payments: payments.rows,
    payment: paymentInfo({ code: inv.code, total: inv.total, paid_amount: inv.paidAmount, status: inv.status }),
  };
}

const cycle = z.enum(['monthly', 'semiannual', 'yearly']);

/** Đăng ký / đổi gói → tạo hoá đơn; gói chỉ có hiệu lực khi hoá đơn được thanh toán. */
billingRouter.post(
  '/tenants/:id/subscription',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const body = z.object({ planId: z.uuid(), billingCycle: cycle }).parse(req.body);
    const out = await withAdmin(async (db) => {
      const t = await db.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [req.params['id']]);
      if (!t.rows[0]) throw notFound('Không tìm thấy cửa hàng');
      if (t.rows[0].status === 'cancelled') throw new HttpError(409, 'Cửa hàng đã ngừng dịch vụ');
      const id = await createSubscriptionInvoice(db, {
        tenantId: String(req.params['id']),
        planId: body.planId,
        cycle: body.billingCycle,
        source: 'admin',
        createdBy: req.admin!.sub,
      });
      await audit(db, req.admin!.sub, 'invoice.create', 'invoice', id, body);
      return invoiceDetail(db, id);
    });
    res.status(201).json(out);
  }),
);

billingRouter.get(
  '/invoices',
  route(async (req, res) => {
    const q = z
      .object({
        status: z.enum(['open', 'paid', 'void']).optional(),
        tenantId: z.uuid().optional(),
        /** Chỉ hoá đơn thanh toán xong từ thời điểm này — ô “Đã thu tháng này” ở Tổng quan. */
        paidFrom: z.coerce.date().optional(),
        /** Có khoản thu nhận trong [paymentFrom, paymentTo) — cột tháng ở biểu đồ “Tiền cước đã thu”. */
        paymentFrom: z.coerce.date().optional(),
        paymentTo: z.coerce.date().optional(),
        /** Gói của dòng gói cước đầu tiên (cách Tổng quan chia gói); none = hoá đơn không có gói cước. */
        planId: z.union([z.uuid(), z.literal('none')]).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: offsetParam,
      })
      .parse(req.query);
    const { rows, total } = await withAdmin(async (db) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.status) where.push(`i.status = $${params.push(q.status)}`);
      if (q.tenantId) where.push(`i.tenant_id = $${params.push(q.tenantId)}`);
      if (q.paidFrom) where.push(`i.paid_at >= $${params.push(q.paidFrom)}`);
      if (q.paymentFrom || q.paymentTo) {
        const range: string[] = [];
        if (q.paymentFrom) range.push(`bp.received_at >= $${params.push(q.paymentFrom)}`);
        if (q.paymentTo) range.push(`bp.received_at < $${params.push(q.paymentTo)}`);
        where.push(`EXISTS (SELECT 1 FROM billing_payments bp WHERE bp.invoice_id = i.id AND ${range.join(' AND ')})`);
      }
      if (q.planId) {
        const first = `(SELECT ii.plan_id FROM invoice_items ii WHERE ii.invoice_id = i.id AND ii.type = 'subscription' ORDER BY ii.created_at LIMIT 1)`;
        where.push(q.planId === 'none' ? `${first} IS NULL` : `${first} = $${params.push(q.planId)}`);
      }
      const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM invoices i ${cond}`, params)).rows[0]!.n;
      params.push(q.limit, q.offset);
      const rows = (
        await db.query(
          `SELECT ${INVOICE_COLS} FROM invoices i JOIN tenants t ON t.id = i.tenant_id ${cond}
           ORDER BY (i.status = 'open') DESC, i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
          params,
        )
      ).rows;
      return { rows, total };
    });
    setTotal(res, total);
    res.json(rows);
  }),
);

billingRouter.get(
  '/invoices/:id',
  route(async (req, res) => {
    res.json(await withAdmin((db) => invoiceDetail(db, String(req.params['id']))));
  }),
);

/** Ghi nhận tiền mặt / chuyển khoản không qua webhook. */
billingRouter.post(
  '/invoices/:id/payments',
  requireAdmin('super_admin', 'technician'),
  route(async (req, res) => {
    const body = z
      .object({
        method: z.enum(['cash', 'bank_manual']),
        amount: z.number().int().min(1).max(1_000_000_000),
        note: z.string().trim().max(300).optional(),
      })
      .parse(req.body);
    const out = await withAdmin(async (db) => {
      const result = await recordPayment(db, String(req.params['id']), { ...body, recordedBy: req.admin!.sub });
      if (result.status === 'not_open') throw new HttpError(409, `Hoá đơn ${result.invoiceCode} không còn mở`);
      await audit(db, req.admin!.sub, 'invoice.payment', 'invoice', String(req.params['id']), body);
      return invoiceDetail(db, String(req.params['id']));
    });
    res.json(out);
  }),
);

billingRouter.post(
  '/invoices/:id/void',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const out = await withAdmin(async (db) => {
      await voidInvoice(db, String(req.params['id']));
      await audit(db, req.admin!.sub, 'invoice.void', 'invoice', String(req.params['id']));
      return invoiceDetail(db, String(req.params['id']));
    });
    res.json(out);
  }),
);

billingRouter.get(
  '/billing/config',
  route(async (_req, res) => {
    res.json({ bank: billingBank() });
  }),
);

/** Giao dịch ngân hàng (mặc định: chưa khớp — cần đối soát tay). */
billingRouter.get(
  '/bank-transactions',
  route(async (req, res) => {
    const q = z
      .object({
        matched: z.enum(['invoice', 'pos_order', 'none', 'ignored', 'all']).default('none'),
        limit: z.coerce.number().int().min(1).max(500).default(200),
        offset: offsetParam,
      })
      .parse(req.query);
    const { rows, total } = await withAdmin(async (db) => {
      const cond = q.matched === 'all' ? '' : 'WHERE matched_type = $1';
      const params: unknown[] = q.matched === 'all' ? [] : [q.matched];
      const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM bank_transactions ${cond}`, params)).rows[0]!.n;
      params.push(q.limit, q.offset);
      const rows = (
        await db.query(
          `SELECT id, provider, txn_id AS "txnId", amount, description, account_number AS "accountNumber",
                  transacted_at AS "transactedAt", matched_type AS "matchedType", matched_id AS "matchedId"
           FROM bank_transactions ${cond}
           ORDER BY transacted_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
          params,
        )
      ).rows;
      return { rows, total };
    });
    setTotal(res, total);
    res.json(rows);
  }),
);

/** Đối soát tay: gán giao dịch chưa khớp vào một hoá đơn (khách ghi sai nội dung), hoặc đánh dấu bỏ qua. */
billingRouter.post(
  '/bank-transactions/:id/match',
  requireAdmin('super_admin'),
  route(async (req, res) => {
    const body = z.union([z.object({ invoiceId: z.uuid() }), z.object({ ignore: z.literal(true) })]).parse(req.body);
    await withAdmin(async (db) => {
      const t = await db.query<{ id: string; amount: number; matched_type: string }>(
        'SELECT id, amount, matched_type FROM bank_transactions WHERE id = $1 FOR UPDATE',
        [req.params['id']],
      );
      const txn = t.rows[0];
      if (!txn) throw notFound('Không tìm thấy giao dịch');
      if (txn.matched_type !== 'none') throw new HttpError(409, 'Giao dịch đã được xử lý');
      if ('ignore' in body) {
        await db.query("UPDATE bank_transactions SET matched_type = 'ignored' WHERE id = $1", [txn.id]);
      } else {
        const result = await recordPayment(db, body.invoiceId, { amount: txn.amount, method: 'vietqr', bankTransactionId: txn.id, recordedBy: req.admin!.sub });
        if (result.status === 'not_open') throw new HttpError(409, `Hoá đơn ${result.invoiceCode} không còn mở`);
        await db.query("UPDATE bank_transactions SET matched_type = 'invoice', matched_id = $2 WHERE id = $1", [txn.id, body.invoiceId]);
      }
      await audit(db, req.admin!.sub, 'bank_transaction.match', 'bank_transaction', txn.id, body);
    });
    res.json({ ok: true });
  }),
);
