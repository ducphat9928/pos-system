/**
 * Voucher / mã giảm giá.
 * - Phát hành: một mã chung (vd KHAITRUONG, giới hạn N lượt hoặc không giới hạn), N mã dùng một lần (tiền tố + 6 ký tự
 *   ngẫu nhiên, cùng một "đợt"), hoặc mỗi khách một mã chỉ khách đó dùng (tặng sinh nhật, khách hạng Vàng…).
 * - Lượt đã dùng = số đơn đã thanh toán / chờ chuyển khoản có voucher_id → nhiều máy cùng bán vẫn đếm đúng sau đồng bộ
 *   (offline hai máy cùng dùng một mã một lượt thì có thể vượt 1 lượt — chấp nhận, như bán quá tồn khi offline).
 * - Thanh toán: trừ sau giảm tay + ưu đãi hạng, trước đổi điểm; tiền voucher cộng vào orders.discount, ghi voucher_discount.
 *   Huỷ đơn → đơn không còn tính lượt (status cancelled); đơn bàn quay lại phục vụ thì gỡ voucher.
 */
import type { ID } from '@pos/shared-types';
import { localDay, normalizeVoucherCode, VOUCHER_CODE_RE, voucherDiscount, voucherStatus, type OrderVoucher, type Voucher, type VoucherInput, type VoucherIssueInput, type VoucherQuery } from '@shared/vouchers';
import { getDb, getDeviceId, newSyncMeta, nowIso, transaction } from '../db/database';
import { currentUser } from '../license';
import { getCustomer } from './customers';

const MAX_ISSUE = 1000;
/** Bỏ ký tự dễ nhầm (0/O, 1/I/L) cho mã khách đọc / gõ tay. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const USED = `(SELECT COUNT(*) FROM orders o WHERE o.voucher_id = v.id AND o.deleted_at IS NULL AND o.status IN ('paid', 'pending_payment'))`;

interface Row {
  id: string;
  created_at: string;
  code: string;
  name: string;
  kind: Voucher['kind'];
  value: number;
  max_discount: number;
  min_order: number;
  starts_on: string | null;
  ends_on: string | null;
  usage_limit: number;
  customer_id: string | null;
  batch: string | null;
  is_active: number;
  note: string | null;
  used: number;
  customer_name: string | null;
  customer_phone: string | null;
}

const SELECT = `SELECT v.id, v.created_at, v.code, v.name, v.kind, v.value, v.max_discount, v.min_order, v.starts_on, v.ends_on,
  v.usage_limit, v.customer_id, v.batch, v.is_active, v.note, ${USED} AS used, c.name AS customer_name, c.phone AS customer_phone
  FROM vouchers v LEFT JOIN customers c ON c.id = v.customer_id`;

function fromRow(r: Row, today = localDay()): Voucher {
  const v = {
    id: r.id,
    createdAt: r.created_at,
    code: r.code,
    name: r.name,
    kind: r.kind,
    value: r.value,
    maxDiscount: r.max_discount,
    minOrder: r.min_order,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    usageLimit: r.usage_limit,
    customerId: r.customer_id,
    batch: r.batch,
    isActive: r.is_active === 1,
    note: r.note,
    usedCount: r.used,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
  };
  return { ...v, status: voucherStatus(v, today) };
}

function requireOwner(): void {
  if (currentUser()?.role === 'cashier') throw new Error('Chỉ chủ cửa hàng được phát hành / sửa voucher');
}

export function getVoucher(id: ID): Voucher | null {
  const r = getDb().prepare(`${SELECT} WHERE v.id = ? AND v.deleted_at IS NULL`).get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

function findByCode(code: string): Voucher | null {
  const r = getDb().prepare(`${SELECT} WHERE v.code = ? AND v.deleted_at IS NULL`).get(normalizeVoucherCode(code)) as Row | undefined;
  return r ? fromRow(r) : null;
}

export function listVouchers(query: VoucherQuery = {}): Voucher[] {
  const where = ['v.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  const q = query.search?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    where.push(`(v.code LIKE ? ESCAPE '\\' OR v.name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\')`);
    params.push(like.toUpperCase(), like, like, like);
  }
  if (query.batch) {
    where.push('v.batch = ?');
    params.push(query.batch);
  }
  if (query.customerId) {
    where.push('v.customer_id = ?');
    params.push(query.customerId);
  }
  const rows = getDb()
    .prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY v.created_at DESC, v.code LIMIT ?`)
    .all(...params, Math.min(Math.max(1, query.limit ?? 500), 5000)) as unknown as Row[];
  const today = localDay();
  const list = rows.map((r) => fromRow(r, today));
  return query.status && query.status !== 'all' ? list.filter((v) => v.status === query.status) : list;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Kiểm dữ liệu chung của voucher (không gồm mã). */
function clean(input: Omit<VoucherInput, 'code' | 'customerId'>): Omit<VoucherInput, 'code' | 'customerId'> {
  const name = input.name?.trim().slice(0, 80);
  if (!name) throw new Error('Nhập tên chương trình (in trên phiếu)');
  if (input.kind !== 'amount' && input.kind !== 'percent') throw new Error('Loại giảm giá không hợp lệ');
  if (input.kind === 'percent' && (!Number.isInteger(input.value) || input.value < 1 || input.value > 100)) throw new Error('Giảm theo % phải từ 1 đến 100');
  if (input.kind === 'amount' && (!Number.isInteger(input.value) || input.value < 1_000 || input.value > 100_000_000)) throw new Error('Số tiền giảm phải từ 1.000đ');
  for (const [label, v] of [
    ['Giảm tối đa', input.maxDiscount],
    ['Đơn tối thiểu', input.minOrder],
    ['Số lượt dùng', input.usageLimit],
  ] as const) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`${label} phải là số nguyên không âm`);
  }
  const startsOn = input.startsOn || null;
  const endsOn = input.endsOn || null;
  if ((startsOn && !DAY_RE.test(startsOn)) || (endsOn && !DAY_RE.test(endsOn))) throw new Error('Ngày áp dụng không hợp lệ');
  if (startsOn && endsOn && startsOn > endsOn) throw new Error('Ngày hết hạn phải sau ngày bắt đầu');
  return {
    name,
    kind: input.kind,
    value: input.value,
    maxDiscount: input.kind === 'percent' ? input.maxDiscount : 0,
    minOrder: input.minOrder,
    startsOn,
    endsOn,
    usageLimit: input.usageLimit,
    isActive: input.isActive !== false,
    note: input.note?.trim() || null,
  };
}

function checkCode(raw: string, exceptId: ID | null): string {
  const code = normalizeVoucherCode(raw ?? '');
  if (!VOUCHER_CODE_RE.test(code)) throw new Error('Mã voucher 3–24 ký tự: chữ không dấu, số, dấu gạch');
  const dup = getDb().prepare('SELECT 1 FROM vouchers WHERE code = ? AND deleted_at IS NULL AND id IS NOT ?').get(code, exceptId);
  if (dup) throw new Error(`Mã ${code} đã có`);
  return code;
}

function insert(code: string, data: Omit<VoucherInput, 'code' | 'customerId'>, customerId: ID | null, batch: string | null): ID {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO vouchers (id, created_at, updated_at, deleted_at, version, device_id, code, name, kind, value, max_discount, min_order,
         starts_on, ends_on, usage_limit, customer_id, batch, is_active, note)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, code, data.name, data.kind, data.value, data.maxDiscount, data.minOrder,
      data.startsOn, data.endsOn, data.usageLimit, customerId, batch, data.isActive ? 1 : 0, data.note ?? null);
  return m.id;
}

/** Thêm một mã (id = null) hoặc sửa. Mã đã có người dùng: chỉ đổi tên / hạn / số lượt / bật tắt, không đổi mã hay mức giảm. */
export function saveVoucher(id: ID | null, input: VoucherInput): Voucher {
  requireOwner();
  const data = clean(input);
  if (input.customerId && !getCustomer(input.customerId)) throw new Error('Không tìm thấy khách hàng');
  return transaction(() => {
    if (!id) return getVoucher(insert(checkCode(input.code, null), data, input.customerId, null))!;
    const cur = getVoucher(id);
    if (!cur) throw new Error('Không tìm thấy voucher');
    const code = checkCode(input.code, id);
    if (cur.usedCount > 0 && (code !== cur.code || data.kind !== cur.kind || data.value !== cur.value)) {
      throw new Error('Voucher đã có khách dùng — không đổi mã / mức giảm được (tạo voucher mới)');
    }
    getDb()
      .prepare(
        `UPDATE vouchers SET code = ?, name = ?, kind = ?, value = ?, max_discount = ?, min_order = ?, starts_on = ?, ends_on = ?,
           usage_limit = ?, customer_id = ?, is_active = ?, note = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1
         WHERE id = ?`,
      )
      .run(code, data.name, data.kind, data.value, data.maxDiscount, data.minOrder, data.startsOn, data.endsOn, data.usageLimit,
        input.customerId, data.isActive ? 1 : 0, data.note ?? null, nowIso(), getDeviceId(), id);
    return getVoucher(id)!;
  });
}

function randomCode(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const tail = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return prefix ? `${prefix}-${tail}` : tail;
}

/** Phát hành voucher (xem đầu file). Trả về các voucher vừa tạo. */
export function issueVouchers(input: VoucherIssueInput): Voucher[] {
  requireOwner();
  const data = clean(input);
  const prefix = normalizeVoucherCode(input.prefix ?? '').replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return transaction(() => {
    if (input.mode === 'single') return [getVoucher(insert(checkCode(input.code ?? '', null), data, null, null))!];

    const batch = `${localDay()} ${data.name}`.slice(0, 100);
    const unique = (): string => {
      for (let i = 0; i < 20; i++) {
        const c = randomCode(prefix);
        if (!getDb().prepare('SELECT 1 FROM vouchers WHERE code = ? AND deleted_at IS NULL').get(c)) return c;
      }
      throw new Error('Không sinh được mã mới, thử tiền tố khác');
    };
    // Mã sinh tự động mặc định dùng 1 lần
    const once = { ...data, usageLimit: data.usageLimit || 1 };
    const ids: ID[] = [];
    if (input.mode === 'many') {
      const count = input.count ?? 0;
      if (!Number.isInteger(count) || count < 1 || count > MAX_ISSUE) throw new Error(`Số mã phát hành từ 1 đến ${MAX_ISSUE}`);
      for (let i = 0; i < count; i++) ids.push(insert(unique(), once, null, batch));
    } else if (input.mode === 'customers') {
      const customers = [...new Set(input.customerIds ?? [])];
      if (!customers.length) throw new Error('Chọn khách nhận voucher');
      if (customers.length > MAX_ISSUE) throw new Error(`Tối đa ${MAX_ISSUE} khách mỗi đợt`);
      for (const c of customers) {
        if (!getCustomer(c)) throw new Error('Không tìm thấy khách hàng');
        ids.push(insert(unique(), once, c, batch));
      }
    } else {
      throw new Error('Cách phát hành không hợp lệ');
    }
    return ids.map((id) => getVoucher(id)!);
  });
}

export function removeVoucher(id: ID): void {
  requireOwner();
  const v = getVoucher(id);
  if (!v) throw new Error('Không tìm thấy voucher');
  if (v.usedCount > 0) throw new Error('Voucher đã có khách dùng — tắt thay vì xoá');
  getDb().prepare('UPDATE vouchers SET deleted_at = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ?').run(nowIso(), nowIso(), getDeviceId(), id);
}

/** Kiểm mã có dùng được cho đơn này không (ném lỗi tiếng Việt). exceptOrderId: đơn đang thanh toán lại (không tính lượt của chính nó). */
export function checkVoucher(code: string, customerId: ID | null, subtotal: number, exceptOrderId: ID | null = null): Voucher {
  const v = findByCode(code ?? '');
  if (!v) throw new Error(`Không có mã giảm giá ${normalizeVoucherCode(code ?? '')}`);
  const used = exceptOrderId
    ? (getDb().prepare(`SELECT COUNT(*) AS n FROM orders WHERE voucher_id = ? AND id <> ? AND deleted_at IS NULL AND status IN ('paid', 'pending_payment')`).get(v.id, exceptOrderId) as { n: number }).n
    : v.usedCount;
  const status = voucherStatus({ ...v, usedCount: used });
  if (status === 'disabled') throw new Error(`Mã ${v.code} đã ngừng áp dụng`);
  if (status === 'used_up') throw new Error(`Mã ${v.code} đã hết lượt dùng`);
  if (status === 'expired') throw new Error(`Mã ${v.code} đã hết hạn (${v.endsOn!.split('-').reverse().join('/')})`);
  if (status === 'scheduled') throw new Error(`Mã ${v.code} áp dụng từ ${v.startsOn!.split('-').reverse().join('/')}`);
  if (v.customerId && v.customerId !== customerId) throw new Error(`Mã ${v.code} chỉ dành cho khách ${v.customerName ?? ''} — chọn đúng khách trước`.trim());
  if (subtotal < v.minOrder) throw new Error(`Mã ${v.code} áp dụng cho đơn từ ${v.minOrder.toLocaleString('vi-VN')}đ`);
  return { ...v, usedCount: used };
}

/**
 * Lúc thanh toán: kiểm mã + tính tiền giảm. payable = tạm tính − giảm tay − ưu đãi hạng. Gọi trong transaction().
 * Không có mã → null.
 */
export function prepareVoucher(code: string | null | undefined, customerId: ID | null, subtotal: number, payable: number, orderId: ID | null = null): { id: ID; amount: number } | null {
  if (!code?.trim()) return null;
  const v = checkVoucher(code, customerId, subtotal, orderId);
  const amount = voucherDiscount(v, subtotal, payable);
  if (amount <= 0) throw new Error(`Mã ${v.code} không giảm được cho đơn này`);
  return { id: v.id, amount };
}

/** Voucher của đơn (hoá đơn / chi tiết đơn). */
export function orderVoucher(orderId: ID): OrderVoucher | null {
  const r = getDb()
    .prepare('SELECT v.code, v.name, o.voucher_discount AS amount FROM orders o JOIN vouchers v ON v.id = o.voucher_id WHERE o.id = ? AND o.voucher_discount > 0')
    .get(orderId) as OrderVoucher | undefined;
  return r ? { ...r } : null;
}
