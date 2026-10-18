import { cleanItemOptions, optionsLabel, optionsTotal, parseItemOptions, type DiningTable, type ID, type OrderItemOption } from '@pos/shared-types';
import type { OrderDetail, TableInput, TableItemInput, TableItemUpdate, TableView, TimerView } from '@shared/ipc';
import type { KitchenLine } from '@shared/kitchen';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';
import { getOrder, nextOrderCode } from './orders';
import { getProduct } from './products';
import { getCurrentStaffId } from './staff';
import {
  closeSession,
  discardOpenSessions,
  dropSessionOfItem,
  getRate,
  hasRunningSession,
  insertSession,
  isPaused,
  pauseSession,
  resumeSession,
  runningSession,
  sessionCharge,
} from './timing';
import { hourlyPriceAt, type TimeSession } from '@pos/shared-types';
import { upcomingByTable } from './reservations';

/**
 * Bàn / phòng và đơn gọi tại bàn (bước I1).
 * - Bàn đang phục vụ = có đơn `draft` với table_id; thanh toán qua orders.payDraft (trừ kho lúc đó).
 * - Mỗi lần gọi món là dòng mới chưa gửi bếp (kitchen_sent_at NULL); bấm thêm cùng món chưa gửi thì cộng dồn.
 * - Món đã gửi bếp: giảm số lượng = trả về phần huỷ để in phiếu HUỶ; tăng = thêm dòng mới chưa gửi.
 */

const MAX_LINES = 200;
const MAX_QTY = 1_000;
const NAME_MAX = 40;
const NOTE_MAX = 200;
const OPEN = "status IN ('draft', 'pending_payment') AND deleted_at IS NULL";
const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';

interface TableRow extends SyncRow {
  name: string;
  area: string | null;
  sort_order: number;
  time_rate_id: string | null;
}

const fromRow = (r: TableRow): DiningTable => ({
  ...syncMetaFromRow(r),
  name: r.name,
  area: r.area,
  sortOrder: r.sort_order,
  timeRateId: r.time_rate_id,
});
const TABLE_COLS = `${SYNC_SELECT}, name, area, sort_order, time_rate_id`;

/** "Bàn 2" trước "Bàn 10". */
const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

const isMoney = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function cleanNote(note: string | null | undefined): string | null {
  const n = note?.trim();
  if (!n) return null;
  if (n.length > NOTE_MAX) throw new Error(`Ghi chú tối đa ${NOTE_MAX} ký tự`);
  return n;
}

export function getTable(id: ID): DiningTable | null {
  const r = getDb().prepare(`SELECT ${TABLE_COLS} FROM dining_tables WHERE id = ? AND deleted_at IS NULL`).get(id) as
    | TableRow
    | undefined;
  return r ? fromRow(r) : null;
}

function openOrderRow(tableId: ID): { id: string; status: 'draft' | 'pending_payment' } | undefined {
  return getDb().prepare(`SELECT id, status FROM orders WHERE table_id = ? AND ${OPEN} ORDER BY created_at DESC LIMIT 1`).get(tableId) as
    | { id: string; status: 'draft' | 'pending_payment' }
    | undefined;
}

/** Bàn đang có đơn mở — mở đơn mới cần kiểm hạn gói (main/ipc.ts). */
export function hasOpenOrder(tableId: ID): boolean {
  return openOrderRow(tableId) !== undefined;
}

// ---------- Bàn ----------

export function listTables(): TableView[] {
  const db = getDb();
  const tables = (db.prepare(`SELECT ${TABLE_COLS} FROM dining_tables WHERE deleted_at IS NULL`).all() as unknown as TableRow[]).map(
    fromRow,
  );
  const orders = db
    .prepare(
      `SELECT o.id, o.code, o.status, o.table_id, o.created_at, o.total,
         COALESCE(SUM(i.line_total), 0) AS items_total, COALESCE(SUM(i.qty), 0) AS item_count,
         COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.kitchen_sent_at IS NULL AND i.time_session_id IS NULL THEN 1 ELSE 0 END), 0) AS unsent
       FROM orders o LEFT JOIN order_items i ON i.order_id = o.id AND i.deleted_at IS NULL
       WHERE o.table_id IS NOT NULL AND o.status IN ('draft', 'pending_payment') AND o.deleted_at IS NULL
       GROUP BY o.id ORDER BY o.created_at`,
    )
    .all() as {
    id: string;
    code: string;
    status: 'draft' | 'pending_payment';
    table_id: string;
    created_at: string;
    total: number;
    items_total: number;
    item_count: number;
    unsent: number;
  }[];
  // Cùng bàn có hai đơn mở (hai máy mở cùng lúc khi mất mạng) → hiện đơn mới nhất
  const byTable = new Map(orders.map((o) => [o.table_id, o]));
  const booked = upcomingByTable();
  return tables
    .map((t) => {
      const o = byTable.get(t.id);
      const s = o ? runningSession(t.id) : null;
      return {
        ...t,
        timer: s && s.orderId === o?.id ? timerView(s) : null,
        reservation: (() => {
          const r = booked.get(t.id);
          return r ? { id: r.id, customerName: r.customerName, startAt: r.startAt, partySize: r.partySize, late: r.late } : null;
        })(),
        order: o
          ? {
              id: o.id,
              code: o.code,
              status: o.status,
              total: o.status === 'draft' ? o.items_total : o.total,
              itemCount: o.item_count,
              unsentCount: o.unsent,
              openedAt: o.created_at,
            }
          : null,
      };
    })
    .sort((a, b) => collator.compare(a.area ?? '', b.area ?? '') || a.sortOrder - b.sortOrder || collator.compare(a.name, b.name));
}

function cleanTableInput(input: TableInput): TableInput {
  const name = input.name?.trim() ?? '';
  if (!name) throw new Error('Nhập tên bàn');
  if (name.length > NAME_MAX) throw new Error(`Tên bàn tối đa ${NAME_MAX} ký tự`);
  const area = input.area?.trim() || null;
  if (area && area.length > NAME_MAX) throw new Error(`Tên khu vực tối đa ${NAME_MAX} ký tự`);
  if (input.timeRateId && !getRate(input.timeRateId)) throw new Error('Không tìm thấy bảng giá giờ');
  return { name, area, timeRateId: input.timeRateId };
}

function assertNameFree(name: string, exceptId: ID | null): void {
  const dup = getDb()
    .prepare('SELECT id FROM dining_tables WHERE deleted_at IS NULL AND lower(name) = lower(?) AND id IS NOT ?')
    .get(name, exceptId) as { id: string } | undefined;
  if (dup) throw new Error(`Đã có bàn tên "${name}"`);
}

export function saveTable(id: ID | null, input: TableInput): DiningTable {
  const { name, area, timeRateId } = cleanTableInput(input);
  return transaction(() => {
    const db = getDb();
    assertNameFree(name, id);
    if (id) {
      const cur = getTable(id);
      if (!cur) throw new Error('Không tìm thấy bàn');
      // Đổi bảng giá khi đang tính giờ: phiên đang chạy giữ giá cũ, lần bắt đầu sau mới theo giá mới
      const rateId = timeRateId === undefined ? cur.timeRateId : timeRateId;
      db.prepare(`UPDATE dining_tables SET name = ?, area = ?, time_rate_id = ?, ${BUMP} WHERE id = ?`).run(name, area, rateId, nowIso(), getDeviceId(), id);
      return getTable(id)!;
    }
    const m = newSyncMeta();
    const { n } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM dining_tables').get() as { n: number };
    db.prepare(
      `INSERT INTO dining_tables (id, created_at, updated_at, deleted_at, version, device_id, name, area, sort_order, time_rate_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?)`,
    ).run(m.id, m.createdAt, m.updatedAt, m.deviceId, name, area, n, timeRateId ?? null);
    return getTable(m.id)!;
  });
}

/** Tạo nhanh "Bàn 1…Bàn N": tên đã có thì bỏ qua. */
export function createTables(names: string[], area: string | null): number {
  if (!Array.isArray(names) || names.length === 0) throw new Error('Chưa có tên bàn');
  if (names.length > 200) throw new Error('Tạo tối đa 200 bàn một lần');
  return transaction(() => {
    const existing = new Set(
      (getDb().prepare('SELECT lower(name) AS n FROM dining_tables WHERE deleted_at IS NULL').all() as { n: string }[]).map((r) => r.n),
    );
    let created = 0;
    for (const raw of names) {
      const input = cleanTableInput({ name: raw, area });
      if (existing.has(input.name.toLowerCase())) continue;
      saveTable(null, input);
      existing.add(input.name.toLowerCase());
      created++;
    }
    return created;
  });
}

export function removeTable(id: ID): void {
  transaction(() => {
    if (!getTable(id)) throw new Error('Không tìm thấy bàn');
    if (hasOpenOrder(id)) throw new Error('Bàn đang có khách — thanh toán hoặc huỷ đơn trước khi xoá');
    const now = nowIso();
    getDb().prepare(`UPDATE dining_tables SET deleted_at = ?, ${BUMP} WHERE id = ?`).run(now, now, getDeviceId(), id);
  });
}

// ---------- Đơn tại bàn ----------

export function getTableOrder(tableId: ID): OrderDetail | null {
  const row = openOrderRow(tableId);
  return row ? getOrder(row.id) : null;
}

/** Tính lại tạm tính của đơn draft; hết món thì xoá đơn (bàn trống lại). Trả về false nếu đơn đã bị xoá. */
function recalc(orderId: ID): boolean {
  const db = getDb();
  const now = nowIso();
  const { n, total } = db
    .prepare('SELECT COUNT(*) AS n, COALESCE(SUM(line_total), 0) AS total FROM order_items WHERE order_id = ? AND deleted_at IS NULL')
    .get(orderId) as { n: number; total: number };
  // Phòng đang tính giờ (chưa gọi món) vẫn giữ đơn
  if (n === 0 && !hasRunningSession(orderId)) {
    db.prepare(`UPDATE orders SET deleted_at = ?, ${BUMP} WHERE id = ?`).run(now, now, getDeviceId(), orderId);
    return false;
  }
  db.prepare(`UPDATE orders SET subtotal = ?, total = ?, discount = 0, ${BUMP} WHERE id = ?`).run(total, total, now, getDeviceId(), orderId);
  return true;
}

function insertItem(
  orderId: ID,
  p: { id: ID; name: string; warrantyMonths: number },
  qty: number,
  unitPrice: number,
  note: string | null,
  options: OrderItemOption[] = [],
): void {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO order_items (id, created_at, updated_at, deleted_at, version, device_id,
        order_id, product_id, product_name, serial_id, qty, unit_price, discount, line_total, warranty_months, note, kitchen_sent_at, options)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, ?, NULL, ?)`,
    )
    .run(
      m.id, m.createdAt, m.updatedAt, m.deviceId, orderId, p.id, p.name, qty, unitPrice, qty * unitPrice, p.warrantyMonths, note,
      options.length ? JSON.stringify(options) : null,
    );
}

/** Mở đơn draft cho bàn trống (gọi trong transaction). */
export function createDraftOrder(tableId: ID): ID {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO orders (id, created_at, updated_at, deleted_at, version, device_id,
        code, customer_id, staff_id, status, subtotal, discount, total, paid_amount, note, paid_at, table_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, NULL, ?, 'draft', 0, 0, 0, 0, NULL, NULL, ?)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, nextOrderCode(), getCurrentStaffId(), tableId);
  return m.id;
}

/** Gọi món cho bàn; bàn trống thì mở đơn mới (draft). */
export function addTableItems(tableId: ID, items: TableItemInput[]): OrderDetail {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Chưa chọn món');
  if (items.length > 50) throw new Error('Gọi tối đa 50 món một lần');
  return transaction(() => {
    const db = getDb();
    const table = getTable(tableId);
    if (!table) throw new Error('Không tìm thấy bàn');
    const open = openOrderRow(tableId);
    if (open?.status === 'pending_payment') throw new Error(`${table.name} đang chờ chuyển khoản — huỷ mã QR trước khi gọi thêm món`);

    const orderId = open?.id ?? createDraftOrder(tableId);

    // Cùng món, cùng giá, cùng ghi chú, cùng tuỳ chọn, chưa gửi bếp → cộng dồn
    const findUnsent = db.prepare(
      `SELECT id, qty FROM order_items WHERE order_id = ? AND product_id = ? AND deleted_at IS NULL AND kitchen_sent_at IS NULL
         AND discount = 0 AND unit_price = ? AND note IS ? AND options IS ? ORDER BY rowid DESC LIMIT 1`,
    );
    for (const [i, item] of items.entries()) {
      const product = getProduct(item.productId);
      if (!product) throw new Error(`Món ${i + 1}: không tìm thấy sản phẩm`);
      if (!product.isActive) throw new Error(`"${product.name}" đã ngừng bán`);
      if (product.trackingMode === 'serial') throw new Error(`"${product.name}" quản lý theo serial — bán ở màn Bán hàng`);
      if (!Number.isInteger(item.qty) || item.qty <= 0 || item.qty > MAX_QTY) throw new Error(`"${product.name}": số lượng không hợp lệ`);
      const note = cleanNote(item.note);
      const options = cleanItemOptions(item.options);
      const optionsJson = options.length ? JSON.stringify(options) : null;
      const unitPrice = product.salePrice + optionsTotal(options);
      const same = findUnsent.get(orderId, product.id, unitPrice, note, optionsJson) as { id: string; qty: number } | undefined;
      if (same) {
        const qty = same.qty + item.qty;
        if (qty > MAX_QTY) throw new Error(`"${product.name}": số lượng không hợp lệ`);
        db.prepare(`UPDATE order_items SET qty = ?, line_total = ? * unit_price, ${BUMP} WHERE id = ?`).run(qty, qty, nowIso(), getDeviceId(), same.id);
      } else {
        insertItem(orderId, product, item.qty, unitPrice, note, options);
      }
    }
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM order_items WHERE order_id = ? AND deleted_at IS NULL').get(orderId) as { n: number };
    if (n > MAX_LINES) throw new Error('Đơn quá nhiều dòng món');
    recalc(orderId);
    return getOrder(orderId)!;
  });
}

interface EditableItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  qty: number;
  unit_price: number;
  discount: number;
  warranty_months: number;
  note: string | null;
  kitchen_sent_at: string | null;
  time_session_id: string | null;
  options: string | null;
  status: string;
}

function editableItem(itemId: ID): EditableItem {
  const item = getDb()
    .prepare(
      `SELECT i.id, i.order_id, i.product_id, i.product_name, i.qty, i.unit_price, i.discount, i.warranty_months, i.note, i.kitchen_sent_at, i.time_session_id, i.options, o.status
       FROM order_items i JOIN orders o ON o.id = i.order_id
       WHERE i.id = ? AND i.deleted_at IS NULL AND o.deleted_at IS NULL AND o.table_id IS NOT NULL`,
    )
    .get(itemId) as EditableItem | undefined;
  if (!item) throw new Error('Không tìm thấy món');
  if (item.status === 'pending_payment') throw new Error('Đơn đang chờ chuyển khoản — huỷ mã QR trước khi sửa món');
  if (item.status !== 'draft') throw new Error('Đơn không còn mở');
  return item;
}

/**
 * Sửa một dòng món. Trả về đơn sau khi sửa (null = hết món, bàn trống) và phần món đã gửi bếp bị huỷ (để in phiếu HUỶ).
 */
export function updateTableItem(itemId: ID, patch: TableItemUpdate): { detail: OrderDetail | null; cancelled: KitchenLine[] } {
  return transaction(() => {
    const db = getDb();
    const item = editableItem(itemId);
    if (patch.options !== undefined) return updateItemOptions(item, patch.options, patch.note);
    if (item.time_session_id && patch.qty !== undefined && patch.qty !== 0 && patch.qty !== item.qty) throw new Error('Tiền giờ không đổi số lượng — bỏ dòng hoặc sửa giá');
    if (item.time_session_id && patch.qty === 0) dropSessionOfItem(item.id);
    const qty = patch.qty ?? item.qty;
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) throw new Error('Số lượng không hợp lệ');
    const unitPrice = patch.unitPrice ?? item.unit_price;
    if (!isMoney(unitPrice)) throw new Error('Đơn giá không hợp lệ');
    const discount = patch.discount ?? item.discount;
    if (!isMoney(discount) || discount > qty * unitPrice) throw new Error('Giảm giá không hợp lệ');
    const sent = item.kitchen_sent_at !== null;
    // Món đã gửi bếp giữ nguyên ghi chú như trên phiếu đã in
    const note = sent || patch.note === undefined ? item.note : cleanNote(patch.note);
    const now = nowIso();
    const cancelled: KitchenLine[] = [];

    let keepQty = qty;
    const options = parseItemOptions(item.options);
    if (sent && qty < item.qty) cancelled.push({ name: item.product_name, qty: item.qty - qty, options: optionsLabel(options) || null, note: item.note });
    if (sent && qty > item.qty) {
      // Gọi thêm món đã gửi bếp → dòng mới chưa gửi, phiếu bếp lần sau chỉ in phần thêm
      insertItem(item.order_id, { id: item.product_id, name: item.product_name, warrantyMonths: item.warranty_months }, qty - item.qty, unitPrice, item.note, options);
      keepQty = item.qty;
    }

    if (keepQty === 0) {
      db.prepare(`UPDATE order_items SET deleted_at = ?, ${BUMP} WHERE id = ?`).run(now, now, getDeviceId(), item.id);
    } else {
      db.prepare(`UPDATE order_items SET qty = ?, unit_price = ?, discount = ?, line_total = ?, note = ?, ${BUMP} WHERE id = ?`).run(
        keepQty,
        unitPrice,
        Math.min(discount, keepQty * unitPrice),
        keepQty * unitPrice - Math.min(discount, keepQty * unitPrice),
        note,
        now,
        getDeviceId(),
        item.id,
      );
    }
    const alive = recalc(item.order_id);
    return { detail: alive ? getOrder(item.order_id) : null, cancelled };
  });
}

/**
 * Đổi tuỳ chọn (+ ghi chú) một dòng — vd khách thêm trân châu lúc thanh toán. Giá gốc giữ như lúc gọi (kể cả đã sửa giá).
 * Món đã gửi bếp mà đổi tuỳ chọn: in phiếu huỷ dòng cũ, dòng thành chưa gửi để bếp / bar làm lại theo tuỳ chọn mới.
 * Gọi trong transaction của updateTableItem.
 */
function updateItemOptions(item: ReturnType<typeof editableItem>, input: OrderItemOption[], noteInput: string | null | undefined) {
  if (item.time_session_id) throw new Error('Tiền giờ không có tuỳ chọn');
  const old = parseItemOptions(item.options);
  const next = cleanItemOptions(input);
  const changed = JSON.stringify(old) !== JSON.stringify(next);
  const sent = item.kitchen_sent_at !== null;
  const resend = sent && changed;
  const unitPrice = item.unit_price - optionsTotal(old) + optionsTotal(next);
  if (!isMoney(unitPrice)) throw new Error('Đơn giá không hợp lệ');
  const discount = Math.min(item.discount, item.qty * unitPrice);
  // Đã gửi bếp mà không đổi tuỳ chọn → giữ ghi chú như trên phiếu đã in
  const note = noteInput === undefined || (sent && !resend) ? item.note : cleanNote(noteInput);
  const cancelled: KitchenLine[] = resend ? [{ name: item.product_name, qty: item.qty, options: optionsLabel(old) || null, note: item.note }] : [];
  const now = nowIso();
  getDb()
    .prepare(`UPDATE order_items SET options = ?, unit_price = ?, discount = ?, line_total = ?, note = ?, kitchen_sent_at = ?, ${BUMP} WHERE id = ?`)
    .run(next.length ? JSON.stringify(next) : null, unitPrice, discount, item.qty * unitPrice - discount, note, resend ? null : item.kitchen_sent_at, now, getDeviceId(), item.id);
  const alive = recalc(item.order_id);
  return { detail: alive ? getOrder(item.order_id) : null, cancelled };
}

/** Các món chưa gửi bếp của đơn (để in phiếu bếp). */
export function unsentLines(orderId: ID): { ids: ID[]; lines: KitchenLine[]; code: string; tableName: string | null } {
  const detail = getOrder(orderId);
  if (!detail || !['draft', 'pending_payment'].includes(detail.order.status)) throw new Error('Đơn không còn mở');
  const items = detail.items.filter((i) => i.kitchenSentAt === null && i.timeSessionId === null);
  return {
    ids: items.map((i) => i.id),
    lines: items.map((i) => ({ name: i.productName, qty: i.qty, options: optionsLabel(i.options) || null, note: i.note })),
    code: detail.order.code,
    tableName: detail.tableName,
  };
}

/** Đánh dấu đã gửi bếp (sau khi in xong). Dòng đã bị sửa / xoá trong lúc in thì bỏ qua. */
export function markSent(ids: ID[]): void {
  transaction(() => {
    const now = nowIso();
    const stmt = getDb().prepare(`UPDATE order_items SET kitchen_sent_at = ?, ${BUMP} WHERE id = ? AND kitchen_sent_at IS NULL AND deleted_at IS NULL`);
    for (const id of ids) stmt.run(now, now, getDeviceId(), id);
  });
}

/**
 * Chuyển bàn; bàn đích đang phục vụ thì gộp món vào đơn của bàn đích.
 * Phòng đang tính giờ: chốt tiền giờ ở phòng cũ, phòng mới (có bảng giá) tính tiếp từ lúc chuyển.
 * null = phòng chỉ có giờ dưới 1 phút, chuyển sang bàn không tính giờ → không còn gì, bàn trống.
 */
export function moveTable(fromTableId: ID, toTableId: ID): OrderDetail | null {
  if (fromTableId === toTableId) throw new Error('Chọn bàn khác để chuyển');
  return transaction(() => {
    const db = getDb();
    const from = getTable(fromTableId);
    const to = getTable(toTableId);
    if (!from || !to) throw new Error('Không tìm thấy bàn');
    const src = openOrderRow(fromTableId);
    if (!src) throw new Error('Bàn này đang trống');
    if (src.status !== 'draft') throw new Error('Đơn đang chờ chuyển khoản — huỷ mã QR trước khi chuyển bàn');
    const dst = openOrderRow(toTableId);
    if (dst && dst.status !== 'draft') throw new Error(`${to.name} đang chờ chuyển khoản — không gộp được`);

    const running = runningSession(fromTableId);
    const carry = running && running.orderId === src.id ? { paused: isPaused(running) } : null;
    if (running && carry) closeSession(running, from.name);

    const now = nowIso();
    let orderId = src.id;
    if (!dst) {
      db.prepare(`UPDATE orders SET table_id = ?, ${BUMP} WHERE id = ?`).run(toTableId, now, getDeviceId(), src.id);
    } else {
      db.prepare(`UPDATE order_items SET order_id = ?, ${BUMP} WHERE order_id = ? AND deleted_at IS NULL`).run(dst.id, now, getDeviceId(), src.id);
      db.prepare(`UPDATE time_sessions SET order_id = ?, ${BUMP} WHERE order_id = ? AND deleted_at IS NULL`).run(dst.id, now, getDeviceId(), src.id);
      recalc(src.id); // hết món → đơn cũ bị xoá
      orderId = dst.id;
    }
    if (carry && to.timeRateId && !runningSession(toTableId)) {
      const s = insertSession(orderId, toTableId, to.timeRateId);
      if (carry.paused) pauseSession(s);
    }
    return recalc(orderId) ? getOrder(orderId)! : null;
  });
}

/** Huỷ cả đơn của bàn (khách về, mở nhầm bàn). Các món đã gửi bếp được trả về để in phiếu HUỶ. */
export function cancelTableOrder(tableId: ID, reason: string | null = null): { code: string; tableName: string; cancelled: KitchenLine[] } {
  return transaction(() => {
    const table = getTable(tableId);
    if (!table) throw new Error('Không tìm thấy bàn');
    const open = openOrderRow(tableId);
    if (!open) throw new Error('Bàn này đang trống');
    if (open.status !== 'draft') throw new Error('Đơn đang chờ chuyển khoản — huỷ mã QR trước');
    const detail = getOrder(open.id)!;
    discardOpenSessions(open.id);
    const note = [detail.order.note, `Huỷ bàn${reason?.trim() ? `: ${reason.trim()}` : ''}`].filter(Boolean).join(' · ');
    getDb().prepare(`UPDATE orders SET status = 'cancelled', note = ?, ${BUMP} WHERE id = ?`).run(note, nowIso(), getDeviceId(), open.id);
    return {
      code: detail.order.code,
      tableName: table.name,
      cancelled: detail.items
        .filter((i) => i.kitchenSentAt !== null && i.timeSessionId === null)
        .map((i) => ({ name: i.productName, qty: i.qty, options: optionsLabel(i.options) || null, note: i.note })),
    };
  });
}

// ---------- Tính giờ (karaoke, bida, phòng game…) ----------

function timerView(s: TimeSession): TimerView {
  const rate = getRate(s.rateId);
  const c = sessionCharge(s);
  return {
    sessionId: s.id,
    rateId: s.rateId,
    rateName: rate?.name ?? 'Bảng giá đã xoá',
    startedAt: s.startedAt,
    paused: isPaused(s),
    minutes: c.minutes,
    billedMinutes: c.billedMinutes,
    amount: c.amount,
    pricePerHourNow: rate ? hourlyPriceAt(rate, new Date()) : 0,
  };
}

/** Phiên đang chạy / tạm dừng thuộc đơn đang mở của bàn. */
function openSession(tableId: ID): TimeSession | null {
  const open = openOrderRow(tableId);
  const s = open ? runningSession(tableId) : null;
  return s && s.orderId === open?.id ? s : null;
}

function mustRunning(tableId: ID): TimeSession {
  const s = openSession(tableId);
  if (!s) throw new Error('Bàn này chưa bắt đầu tính giờ');
  return s;
}

export function tableTimer(tableId: ID): TimerView | null {
  const s = openSession(tableId);
  return s ? timerView(s) : null;
}

/** Bắt đầu tính giờ theo bảng giá gắn với bàn; bàn trống thì mở đơn mới. */
export function startTimer(tableId: ID): TimerView {
  return transaction(() => {
    const table = getTable(tableId);
    if (!table) throw new Error('Không tìm thấy bàn');
    const rate = table.timeRateId ? getRate(table.timeRateId) : null;
    if (!rate) throw new Error(`${table.name} chưa gắn bảng giá giờ — gắn ở Quản lý bàn`);
    if (!rate.isActive) throw new Error(`Bảng giá "${rate.name}" đang tạm ngừng`);
    const open = openOrderRow(tableId);
    if (open?.status === 'pending_payment') throw new Error(`${table.name} đang chờ chuyển khoản — huỷ mã QR trước`);
    if (openSession(tableId)) throw new Error(`${table.name} đang tính giờ rồi`);
    const orderId = open?.id ?? createDraftOrder(tableId);
    return timerView(insertSession(orderId, tableId, rate.id));
  });
}

export function pauseTimer(tableId: ID): TimerView {
  return transaction(() => {
    const s = mustRunning(tableId);
    pauseSession(s);
    return tableTimer(tableId)!;
  });
}

export function resumeTimer(tableId: ID): TimerView {
  return transaction(() => {
    const s = mustRunning(tableId);
    resumeSession(s);
    return tableTimer(tableId)!;
  });
}

/** Dừng giờ: tiền giờ thành một dòng đơn. null = dưới 1 phút và đơn không còn món (bàn trống lại). */
export function stopTimer(tableId: ID): OrderDetail | null {
  return transaction(() => {
    const s = mustRunning(tableId);
    closeSession(s, getTable(tableId)?.name ?? '');
    return recalc(s.orderId) ? getOrder(s.orderId) : null;
  });
}
