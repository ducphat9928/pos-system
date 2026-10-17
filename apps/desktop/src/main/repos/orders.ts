import { cleanItemOptions, parseItemOptions, type ID, type Order, type OrderItem, type OrderStatus, type Payment, type PaymentMethod, type PaymentStatus } from '@pos/shared-types';
import type { SQLInputValue } from 'node:sqlite';
import type { CheckoutInput, CheckoutItemInput, CheckoutPayment, CheckoutResult, OrderDetail, OrderListItem, OrderQuery, OrderReturnStatus, PayDraftInput, SalesSummary } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';
import { assertCanCheckout, getLicenseState } from '../license';
import { getCustomer, normalizePhone } from './customers';
import { getProduct } from './products';
import { getSettings } from './settings';
import { getCurrentStaffId } from './staff';
import { allocateFefo } from './batches';
import { awardPoints, orderLoyalty, prepareRedeem, recordRedeem, refundRedeemed } from './loyalty';
import { orderVoucher, prepareVoucher } from './vouchers';
import { createStockMovement, getSerial, setSerialStatus } from './stock';

const MAX_LINES = 200;
const MAX_QTY = 10_000;

// ---------- Mã đơn ----------

/** yyMMdd theo giờ máy (giờ Việt Nam). */
function localDateKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/**
 * Mã đơn dạng HD + yyMMdd + số máy POS 2 chữ số + số thứ tự 4 chữ số trong ngày, vd HD261003010001.
 * Số máy do máy chủ cấp lúc kích hoạt (license.terminalNo) → nhiều máy cùng shop không trùng mã.
 * License cũ chưa có số máy → mã cũ HD + yyMMdd + STT (vd HD2610030001).
 * Mã ngắn để khách gõ vào nội dung chuyển khoản VietQR. Gọi bên trong transaction().
 */
export function nextOrderCode(): string {
  const day = localDateKey();
  const key = `order_seq:${day}`;
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, '1')
     ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1`,
  ).run(key);
  const { value } = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string };
  const lic = getLicenseState();
  const terminal = lic.status === 'active' && lic.claims.terminalNo ? String(lic.claims.terminalNo).padStart(2, '0') : '';
  return `HD${day}${terminal}${value.padStart(4, '0')}`;
}

// ---------- Đọc ----------

interface OrderRow extends SyncRow {
  code: string;
  customer_id: string | null;
  staff_id: string;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  total: number;
  paid_amount: number;
  note: string | null;
  paid_at: string | null;
  table_id: string | null;
}

interface ItemRow extends SyncRow {
  order_id: string;
  product_id: string;
  product_name: string;
  serial_id: string | null;
  qty: number;
  unit_price: number;
  discount: number;
  line_total: number;
  warranty_months: number;
  note: string | null;
  kitchen_sent_at: string | null;
  time_session_id: string | null;
  options: string | null;
}

interface PaymentRow extends SyncRow {
  order_id: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  bank_txn_id: string | null;
  confirmed_at: string | null;
}

const ORDER_SELECT = `SELECT ${SYNC_SELECT}, code, customer_id, staff_id, status, subtotal, discount, total,
  paid_amount, note, paid_at, table_id FROM orders`;

function orderFromRow(r: OrderRow): Order {
  return {
    ...syncMetaFromRow(r),
    code: r.code,
    customerId: r.customer_id,
    staffId: r.staff_id,
    status: r.status,
    subtotal: r.subtotal,
    discount: r.discount,
    total: r.total,
    paidAmount: r.paid_amount,
    note: r.note,
    paidAt: r.paid_at,
    tableId: r.table_id,
  };
}

export function getOrder(id: ID): OrderDetail | null {
  const db = getDb();
  const row = db.prepare(`${ORDER_SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as OrderRow | undefined;
  if (!row) return null;
  const items = db
    .prepare(
      `SELECT ${prefixed('i', SYNC_SELECT)}, i.order_id, i.product_id, i.product_name, i.serial_id, i.qty, i.unit_price,
        i.discount, i.line_total, i.warranty_months, i.note, i.kitchen_sent_at, i.time_session_id, i.options, s.serial AS serial_number
       FROM order_items i LEFT JOIN product_serials s ON s.id = i.serial_id
       WHERE i.order_id = ? AND i.deleted_at IS NULL ORDER BY i.rowid`,
    )
    .all(id) as unknown as (ItemRow & { serial_number: string | null })[];
  const staff = db.prepare('SELECT name FROM staff WHERE id = ?').get(row.staff_id) as { name: string } | undefined;
  const table = row.table_id ? (db.prepare('SELECT name FROM dining_tables WHERE id = ?').get(row.table_id) as { name: string } | undefined) : undefined;
  const payments = db
    .prepare(
      `SELECT ${SYNC_SELECT}, order_id, method, amount, status, bank_txn_id, confirmed_at
       FROM payments WHERE order_id = ? AND deleted_at IS NULL ORDER BY created_at`,
    )
    .all(id) as unknown as PaymentRow[];
  const order = orderFromRow(row);
  return {
    order,
    returnStatus: order.status === 'paid' ? orderReturnStatus(order.id) : null,
    items: items.map((r) => ({
      ...syncMetaFromRow(r),
      orderId: r.order_id,
      productId: r.product_id,
      productName: r.product_name,
      serialId: r.serial_id,
      qty: r.qty,
      unitPrice: r.unit_price,
      discount: r.discount,
      lineTotal: r.line_total,
      warrantyMonths: r.warranty_months,
      note: r.note,
      kitchenSentAt: r.kitchen_sent_at,
      timeSessionId: r.time_session_id,
      options: parseItemOptions(r.options),
      serialNumber: r.serial_number,
    })),
    payments: payments.map((r) => ({
      ...syncMetaFromRow(r),
      orderId: r.order_id,
      method: r.method,
      amount: r.amount,
      status: r.status,
      bankTxnId: r.bank_txn_id,
      confirmedAt: r.confirmed_at,
    })),
    customer: order.customerId ? getCustomer(order.customerId) : null,
    staffName: staff?.name ?? null,
    tableName: table?.name ?? null,
    loyalty: orderLoyalty(order.id, order.customerId),
    voucher: orderVoucher(order.id),
  };
}

/** 'id, created_at' → 'o.id, o.created_at' (dùng khi JOIN). */
function prefixed(alias: string, cols: string): string {
  return cols
    .split(',')
    .map((c) => `${alias}.${c.trim()}`)
    .join(', ');
}

const ORDER_COLS = `${SYNC_SELECT}, code, customer_id, staff_id, status, subtotal, discount, total, paid_amount, note, paid_at, table_id`;
const ORDER_STATUSES: OrderStatus[] = ['draft', 'pending_payment', 'paid', 'cancelled', 'refunded'];

/**
 * Trạng thái trả hàng của đơn `o`: NULL = chưa trả, 'full' = đã trả hết số lượng đã bán, 'partial' = trả một ít.
 * Không đổi orders.status (vẫn 'paid') vì báo cáo đã trừ tiền hoàn theo ngày trả.
 */
const RETURN_STATUS_SQL = `(SELECT CASE
    WHEN COALESCE(SUM(ri.qty), 0) = 0 THEN NULL
    WHEN SUM(ri.qty) >= (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = o.id AND deleted_at IS NULL) THEN 'full'
    ELSE 'partial' END
  FROM order_return_items ri JOIN order_returns r ON r.id = ri.return_id
  WHERE r.order_id = o.id AND r.deleted_at IS NULL AND ri.deleted_at IS NULL)`;

export function orderReturnStatus(orderId: ID): OrderReturnStatus | null {
  const row = getDb().prepare(`SELECT ${RETURN_STATUS_SQL} AS s FROM orders o WHERE o.id = ?`).get(orderId) as { s: OrderReturnStatus | null } | undefined;
  return row?.s ?? null;
}

export function listOrders(query: OrderQuery = {}): OrderListItem[] {
  const where = ['o.deleted_at IS NULL', 'o.created_at >= ?', 'o.created_at < ?'];
  const params: SQLInputValue[] = [query.from ?? '0000', query.to ?? '9999'];
  if (query.status) {
    if (!ORDER_STATUSES.includes(query.status)) throw new Error('Trạng thái đơn không hợp lệ');
    where.push('o.status = ?');
    params.push(query.status);
  }
  if (query.returnStatus) {
    if (query.returnStatus !== 'partial' && query.returnStatus !== 'full') throw new Error('Trạng thái trả hàng không hợp lệ');
    where.push(`${RETURN_STATUS_SQL} = ?`);
    params.push(query.returnStatus);
  }
  const search = query.search?.trim();
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const phone = normalizePhone(search);
    where.push(`(o.code LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR (? IS NOT NULL AND c.phone LIKE ?))`);
    params.push(like, like, phone, phone ? `%${phone}%` : null);
  }
  params.push(Math.min(Math.max(1, query.limit ?? 200), 1000));

  const rows = getDb()
    .prepare(
      `SELECT ${prefixed('o', ORDER_COLS)},
         c.name AS customer_name, c.phone AS customer_phone,
         (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = o.id AND deleted_at IS NULL) AS item_count,
         (SELECT method FROM payments WHERE order_id = o.id AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1) AS payment_method,
         ${RETURN_STATUS_SQL} AS return_status
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.created_at DESC LIMIT ?`,
    )
    .all(...params) as unknown as (OrderRow & {
    customer_name: string | null;
    customer_phone: string | null;
    item_count: number;
    payment_method: PaymentMethod | null;
    return_status: OrderReturnStatus | null;
  })[];
  return rows.map((r) => ({
    ...orderFromRow(r),
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    itemCount: r.item_count,
    paymentMethod: r.payment_method,
    returnStatus: r.return_status,
  }));
}

export function countPendingOrders(): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE deleted_at IS NULL AND status = 'pending_payment'")
    .get() as { n: number };
  return row.n;
}

export function salesSummary(from: string, to: string): SalesSummary {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS order_count, COALESCE(SUM(total), 0) AS revenue FROM orders
       WHERE deleted_at IS NULL AND status = 'paid' AND paid_at >= ? AND paid_at < ?`,
    )
    .get(from, to) as { order_count: number; revenue: number };
  return { orderCount: row.order_count, revenue: row.revenue };
}

// ---------- Thanh toán ----------

const isMoney = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/** Kiểm phương thức thanh toán + giảm giá đơn (trước khi mở transaction). */
function assertPaymentInput(payment: CheckoutPayment | undefined, discount: unknown): asserts payment is CheckoutPayment {
  if (!isMoney(discount)) throw new Error('Giảm giá đơn không hợp lệ');
  if (payment?.method !== 'cash' && payment?.method !== 'vietqr') throw new Error('Phương thức thanh toán không hợp lệ');
  if (payment.method === 'cash' && !isMoney(payment.received)) throw new Error('Số tiền khách đưa không hợp lệ');
  if (payment.method === 'vietqr' && !getSettings().bankAccountNo) {
    throw new Error('Chưa cài đặt tài khoản ngân hàng nhận chuyển khoản');
  }
}

type SaleLine = ReturnType<typeof prepareLines>[number];

/**
 * Kiểm từng dòng (sản phẩm, serial, số lượng, giá, tồn kho) và tính thành tiền. Gọi bên trong transaction().
 * draft = dòng của đơn gọi tại bàn: sản phẩm ngừng bán sau khi đã gọi món vẫn thanh toán được.
 */
function prepareLines(items: CheckoutItemInput[], opts: { draft?: boolean } = {}) {
  const usedSerials = new Set<ID>();
  // Tổng số lượng theo sản phẩm, để một sản phẩm nằm ở nhiều dòng vẫn kiểm tra tồn đúng.
  const qtyByProduct = new Map<ID, number>();

  return items.map((item, i) => {
    const n = i + 1;
    const product = getProduct(item.productId);
    if (!product) throw new Error(`Dòng ${n}: không tìm thấy sản phẩm`);
    if (!product.isActive && !opts.draft) throw new Error(`Dòng ${n}: "${product.name}" đã ngừng bán`);
    if (!Number.isInteger(item.qty) || item.qty <= 0 || item.qty > MAX_QTY) {
      throw new Error(`Dòng ${n}: số lượng không hợp lệ`);
    }
    if (!isMoney(item.unitPrice)) throw new Error(`Dòng ${n}: đơn giá không hợp lệ`);
    if (!isMoney(item.discount)) throw new Error(`Dòng ${n}: giảm giá không hợp lệ`);
    const gross = item.qty * item.unitPrice;
    if (item.discount > gross) throw new Error(`Dòng ${n}: giảm giá lớn hơn thành tiền`);
    const options = cleanItemOptions(item.options);
    const note = item.note?.trim() || null;
    if (note && note.length > 200) throw new Error(`Dòng ${n}: ghi chú tối đa 200 ký tự`);

    let unitCost = product.costPrice;
    let serialId: ID | null = null;
    if (product.trackingMode === 'serial') {
      if (!item.serialId) throw new Error(`"${product.name}" cần chọn serial`);
      if (item.qty !== 1) throw new Error(`Dòng ${n}: mỗi dòng serial chỉ có số lượng 1`);
      const serial = getSerial(item.serialId);
      if (!serial || serial.productId !== product.id) throw new Error(`Dòng ${n}: serial không thuộc sản phẩm này`);
      if (serial.status !== 'in_stock') throw new Error(`Serial ${serial.serial} không còn trong kho`);
      if (usedSerials.has(serial.id)) throw new Error(`Serial ${serial.serial} bị chọn hai lần`);
      usedSerials.add(serial.id);
      serialId = serial.id;
      unitCost = serial.costPrice;
    } else if (item.serialId) {
      throw new Error(`Dòng ${n}: sản phẩm không quản lý theo serial`);
    }

    const totalQty = (qtyByProduct.get(product.id) ?? 0) + item.qty;
    qtyByProduct.set(product.id, totalQty);
    if (product.trackingMode === 'quantity' && !product.isService && totalQty > product.stockQty) {
      throw new Error(`"${product.name}" chỉ còn ${product.stockQty} ${product.unit} trong kho`);
    }

    return { product, item, serialId, unitCost, options, note, lineTotal: gross - item.discount };
  });
}

const sumLines = (lines: SaleLine[]) => lines.reduce((s, l) => s + l.lineTotal, 0);

/**
 * Voucher + đổi điểm, trừ sau giảm giá đơn (input.discount = giảm tay + ưu đãi hạng): voucher tính trên phần còn phải trả,
 * điểm tính trên phần còn lại sau voucher. Trả về tổng giảm giá ghi vào orders.discount.
 */
function extraDiscounts(lines: SaleLine[], input: Pick<CheckoutInput, 'customerId' | 'discount' | 'redeemPoints' | 'voucherCode'>, orderId: ID | null) {
  const subtotal = sumLines(lines);
  const base = subtotal - input.discount;
  const voucher = prepareVoucher(input.voucherCode, input.customerId, subtotal, base, orderId);
  const redeem = prepareRedeem(input.customerId, input.redeemPoints, base - (voucher?.amount ?? 0));
  return { voucher, redeem, discount: input.discount + (voucher?.amount ?? 0) + redeem.amount };
}

/** Tổng tiền + kiểm tiền khách đưa. */
function settleTotals(lines: SaleLine[], discount: number, payment: CheckoutPayment) {
  const subtotal = sumLines(lines);
  if (discount > subtotal) throw new Error('Giảm giá đơn lớn hơn tạm tính');
  const total = subtotal - discount;
  if (payment.method === 'cash' && payment.received < total) throw new Error('Khách đưa chưa đủ tiền');
  if (payment.method === 'vietqr' && total <= 0) throw new Error('Đơn 0 đồng không cần chuyển khoản');
  return { subtotal, total, paidNow: payment.method === 'cash' };
}

/** Trừ kho các dòng + đánh dấu serial đã bán. Hàng được trừ ngay cả khi chờ chuyển khoản (giữ hàng); huỷ đơn sẽ trả lại. */
function deductStock(lines: SaleLine[], orderId: ID, code: string): void {
  for (const l of lines) {
    // Dịch vụ không trừ kho. Theo lô: trừ lô hết hạn sớm nhất trước (FEFO), mỗi lô một phiếu kho
    const parts = l.product.isService
      ? []
      : l.product.trackBatches
      ? allocateFefo(l.product.id, l.item.qty, l.product.name, l.product.unit, l.unitCost)
      : [{ batchId: null, qty: l.item.qty, unitCost: l.unitCost }];
    for (const part of parts) {
      createStockMovement({
        productId: l.product.id,
        serialId: l.serialId,
        batchId: part.batchId,
        type: 'sale',
        qtyChange: -part.qty,
        unitCost: part.unitCost,
        refId: orderId,
        note: code,
      });
    }
    if (l.serialId) setSerialStatus(l.serialId, 'sold', orderId);
  }
}

function insertPayment(orderId: ID, method: CheckoutPayment['method'], total: number, paidNow: boolean): void {
  const pm = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO payments (id, created_at, updated_at, deleted_at, version, device_id,
        order_id, method, amount, status, bank_txn_id, confirmed_at)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(pm.id, pm.createdAt, pm.updatedAt, pm.deviceId, orderId, method, total, paidNow ? 'confirmed' : 'pending', paidNow ? pm.createdAt : null);
}

/**
 * Tạo đơn đã thanh toán tiền mặt: ghi đơn + dòng hàng + thanh toán, trừ kho,
 * đánh dấu serial đã bán — tất cả trong một transaction.
 * Giá và tồn kho luôn kiểm tra lại ở đây (không tin số liệu từ renderer).
 */
export function checkout(input: CheckoutInput): CheckoutResult {
  if (!Array.isArray(input.items) || input.items.length === 0) throw new Error('Giỏ hàng trống');
  if (input.items.length > MAX_LINES) throw new Error('Đơn hàng quá nhiều dòng');
  const payment = input.payment;
  assertPaymentInput(payment, input.discount);
  assertCanCheckout();

  return transaction(() => {
    const db = getDb();
    if (input.customerId && !getCustomer(input.customerId)) throw new Error('Không tìm thấy khách hàng');
    const lines = prepareLines(input.items);
    // Voucher rồi đổi điểm: trừ thêm vào giảm giá đơn
    const { voucher, redeem, discount } = extraDiscounts(lines, input, null);
    const { subtotal, total, paidNow } = settleTotals(lines, discount, payment);

    const meta = newSyncMeta();
    const code = nextOrderCode();
    db.prepare(
      `INSERT INTO orders (id, created_at, updated_at, deleted_at, version, device_id,
        code, customer_id, staff_id, status, subtotal, discount, total, paid_amount, note, paid_at, voucher_id, voucher_discount)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      meta.id, meta.createdAt, meta.updatedAt, meta.deviceId,
      code, input.customerId, getCurrentStaffId(), paidNow ? 'paid' : 'pending_payment',
      subtotal, discount, total, paidNow ? total : 0,
      input.note?.trim() || null, paidNow ? meta.createdAt : null, voucher?.id ?? null, voucher?.amount ?? 0,
    );
    if (input.customerId) recordRedeem(input.customerId, meta.id, redeem, code);

    const insertItem = db.prepare(
      `INSERT INTO order_items (id, created_at, updated_at, deleted_at, version, device_id,
        order_id, product_id, product_name, serial_id, qty, unit_price, discount, line_total, warranty_months, options, note)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const l of lines) {
      const im = newSyncMeta();
      insertItem.run(
        im.id, im.createdAt, im.updatedAt, im.deviceId,
        meta.id, l.product.id, l.product.name, l.serialId, l.item.qty, l.item.unitPrice, l.item.discount,
        l.lineTotal, l.product.warrantyMonths, l.options.length ? JSON.stringify(l.options) : null, l.note,
      );
    }
    deductStock(lines, meta.id, code);
    insertPayment(meta.id, payment.method, total, paidNow);
    if (paidNow) awardPoints(meta.id);

    return { ...getOrder(meta.id)!, change: payment.method === 'cash' ? payment.received - total : 0 };
  });
}

/**
 * Thanh toán đơn gọi tại bàn (draft): kiểm lại giá / tồn, trừ kho lúc này, đơn chuyển sang đã thanh toán
 * (tiền mặt) hoặc chờ chuyển khoản. Không cần "suất bán": đơn đã mở từ lúc gói còn hạn — không khoá giữa đơn.
 */
export function payDraft(input: PayDraftInput): CheckoutResult {
  const payment = input.payment;
  assertPaymentInput(payment, input.discount);
  return transaction(() => {
    const detail = getOrder(input.orderId);
    if (!detail) throw new Error('Không tìm thấy đơn hàng');
    const { order, items } = detail;
    if (order.status !== 'draft') throw new Error(`Đơn ${order.code} không còn mở`);
    if (items.length === 0) throw new Error('Đơn chưa có món nào');
    const running = getDb().prepare('SELECT 1 FROM time_sessions WHERE order_id = ? AND ended_at IS NULL AND deleted_at IS NULL').get(order.id);
    if (running) throw new Error('Phòng đang tính giờ — dừng giờ trước khi thanh toán');
    if (input.customerId && !getCustomer(input.customerId)) throw new Error('Không tìm thấy khách hàng');
    const lines = prepareLines(
      items.map((i) => ({ productId: i.productId, serialId: i.serialId, qty: i.qty, unitPrice: i.unitPrice, discount: i.discount })),
      { draft: true },
    );
    const { voucher, redeem, discount } = extraDiscounts(lines, input, order.id);
    const { subtotal, total, paidNow } = settleTotals(lines, discount, payment);
    const now = nowIso();
    getDb()
      .prepare(
        `UPDATE orders SET status = ?, customer_id = ?, staff_id = ?, subtotal = ?, discount = ?, total = ?, paid_amount = ?,
           note = COALESCE(?, note), paid_at = ?, voucher_id = ?, voucher_discount = ?, ${BUMP} WHERE id = ?`,
      )
      .run(
        paidNow ? 'paid' : 'pending_payment', input.customerId, getCurrentStaffId(), subtotal, discount, total,
        paidNow ? total : 0, input.note?.trim() || null, paidNow ? now : null, voucher?.id ?? null, voucher?.amount ?? 0,
        now, getDeviceId(), order.id,
      );
    if (input.customerId) recordRedeem(input.customerId, order.id, redeem, order.code);
    deductStock(lines, order.id, order.code);
    insertPayment(order.id, payment.method, total, paidNow);
    if (paidNow) awardPoints(order.id);
    return { ...getOrder(order.id)!, change: payment.method === 'cash' ? payment.received - total : 0 };
  });
}

function getPendingOrder(orderId: ID): OrderDetail {
  const detail = getOrder(orderId);
  if (!detail) throw new Error('Không tìm thấy đơn hàng');
  if (detail.order.status !== 'pending_payment') {
    throw new Error(`Đơn ${detail.order.code} không ở trạng thái chờ thanh toán`);
  }
  return detail;
}

const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';

/**
 * Xác nhận đã nhận tiền chuyển khoản (thu ngân bấm tay, hoặc webhook ngân hàng sau này).
 * Gọi lại với đơn đã thanh toán sẽ báo lỗi — tránh ghi nhận hai lần.
 */
export function confirmPayment(orderId: ID, bankTxnId: string | null = null): OrderDetail {
  return transaction(() => {
    const { order, payments } = getPendingOrder(orderId);
    const now = nowIso();
    const db = getDb();
    db.prepare(`UPDATE orders SET status = 'paid', paid_amount = total, paid_at = ?, ${BUMP} WHERE id = ?`).run(
      now, now, getDeviceId(), order.id,
    );
    for (const p of payments.filter((p) => p.status === 'pending')) {
      db.prepare(`UPDATE payments SET status = 'confirmed', confirmed_at = ?, bank_txn_id = ?, ${BUMP} WHERE id = ?`).run(
        now, bankTxnId?.trim() || null, now, getDeviceId(), p.id,
      );
    }
    awardPoints(order.id);
    return getOrder(order.id)!;
  });
}

/**
 * Một khoản chuyển khoản vào đơn đang chờ (webhook ngân hàng): cộng dồn vào paid_amount;
 * đủ tiền (kể cả qua nhiều lần chuyển) → xác nhận đơn. Thừa tiền vẫn xác nhận, thu ngân trả lại phần thừa.
 */
export function receiveTransfer(orderId: ID, amount: number, bankTxnId: string): { detail: OrderDetail; complete: boolean } {
  return transaction(() => {
    const { order } = getPendingOrder(orderId);
    const paid = order.paidAmount + amount;
    if (paid >= order.total) return { detail: confirmPayment(order.id, bankTxnId), complete: true };
    const now = nowIso();
    getDb().prepare(`UPDATE orders SET paid_amount = ?, ${BUMP} WHERE id = ?`).run(paid, now, getDeviceId(), order.id);
    return { detail: getOrder(order.id)!, complete: false };
  });
}

/**
 * Khách quét QR trên phiếu tạm tính (đơn bàn còn draft) và chuyển đủ tiền → chốt đơn như thanh toán VietQR
 * (trừ kho, bàn trống lại) rồi ghi nhận tiền. null = không phải đơn draft hoặc chuyển thiếu (thu ngân xử lý tay —
 * không tự chốt khi khách có thể còn gọi thêm món). Lỗi (vd phòng đang tính giờ) ném ra, không đổi gì.
 */
export function payDraftByTransfer(orderId: ID, amount: number, bankTxnId: string): OrderDetail | null {
  return transaction(() => {
    const detail = getOrder(orderId);
    if (!detail || detail.order.status !== 'draft' || detail.items.length === 0) return null;
    if (amount < detail.order.total) return null;
    payDraft({ orderId, customerId: detail.order.customerId, discount: 0, payment: { method: 'vietqr' } });
    return receiveTransfer(orderId, amount, bankTxnId).detail;
  });
}

/**
 * Huỷ đơn chờ thanh toán: hoàn kho từng dòng và trả serial về kho.
 * Đơn gọi tại bàn thì quay lại "đang phục vụ" (draft) — khách chưa chuyển khoản vẫn còn ngồi bàn.
 */
export function cancelOrder(orderId: ID, reason: string | null = null): OrderDetail {
  return transaction(() => {
    const { order, items, payments } = getPendingOrder(orderId);
    const now = nowIso();
    const db = getDb();
    // Hoàn kho đúng lô đã trừ lúc bán (một sản phẩm có thể đã trừ nhiều lô)
    const saleParts = db
      .prepare(
        `SELECT product_id, batch_id, SUM(-qty_change) AS qty, MAX(unit_cost) AS unit_cost FROM stock_movements
         WHERE ref_id = ? AND type = 'sale' AND batch_id IS NOT NULL AND deleted_at IS NULL GROUP BY product_id, batch_id`,
      )
      .all(order.id) as { product_id: string; batch_id: string; qty: number; unit_cost: number }[];
    const batchedQty = new Map<string, number>();
    for (const p of saleParts) {
      createStockMovement({ productId: p.product_id, batchId: p.batch_id, type: 'return', qtyChange: p.qty, unitCost: p.unit_cost, refId: order.id, note: `Huỷ ${order.code}` });
      batchedQty.set(p.product_id, (batchedQty.get(p.product_id) ?? 0) + p.qty);
    }
    for (const item of items) {
      // Dịch vụ không có phiếu kho để hoàn
      if (getProduct(item.productId)?.isService) continue;
      // Phần đã hoàn theo lô ở trên thì không hoàn lần nữa
      const already = Math.min(batchedQty.get(item.productId) ?? 0, item.qty);
      if (already > 0) batchedQty.set(item.productId, (batchedQty.get(item.productId) ?? 0) - already);
      if (already === item.qty) continue;
      const serial = item.serialId ? getSerial(item.serialId) : null;
      createStockMovement({
        productId: item.productId,
        serialId: item.serialId,
        type: 'return',
        qtyChange: item.qty - already,
        unitCost: serial?.costPrice ?? getProduct(item.productId)?.costPrice ?? 0,
        refId: order.id,
        note: `Huỷ ${order.code}`,
      });
      if (item.serialId) setSerialStatus(item.serialId, 'in_stock', null);
    }
    if (order.tableId) {
      // Bàn quay lại phục vụ: gỡ voucher (thanh toán lại thì nhập lại mã)
      db.prepare(`UPDATE orders SET status = 'draft', paid_amount = 0, voucher_id = NULL, voucher_discount = 0, ${BUMP} WHERE id = ?`).run(now, getDeviceId(), order.id);
    } else {
      const note = [order.note, reason?.trim() && `Huỷ: ${reason.trim()}`].filter(Boolean).join(' · ') || null;
      db.prepare(`UPDATE orders SET status = 'cancelled', note = ?, ${BUMP} WHERE id = ?`).run(note, now, getDeviceId(), order.id);
    }
    for (const p of payments.filter((p) => p.status === 'pending')) {
      db.prepare(`UPDATE payments SET status = 'failed', ${BUMP} WHERE id = ?`).run(now, getDeviceId(), p.id);
    }
    // Điểm đã đổi cho đơn này trả lại khách (đơn bàn thanh toán lại thì đổi lại từ đầu)
    refundRedeemed(order.id, `Huỷ ${order.code}`);
    return getOrder(order.id)!;
  });
}
