import { computeTimeCharge, formatMinutes, timeRateError, type ID, type TimeCharge, type TimePause, type TimeRate, type TimeSession, type TimeWindow } from '@pos/shared-types';
import type { TimeRateInput } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';

/**
 * Bảng giá giờ + phiên tính giờ (karaoke, bida, phòng game, spa).
 * - Mỗi bảng giá có một sản phẩm dịch vụ đi kèm (đơn vị "giờ") — dòng tiền giờ trỏ vào đó để báo cáo theo sản phẩm.
 * - Phiên tính giờ gắn với đơn đang mở của bàn; dừng giờ → chốt tiền thành một dòng đơn (order_items.time_session_id).
 * Thao tác bàn / đơn (mở đơn, chuyển phòng, huỷ) nằm ở tables.ts.
 */

const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';

interface RateRow extends SyncRow {
  name: string;
  product_id: string;
  price_per_hour: number;
  block_minutes: number;
  min_minutes: number;
  windows: string;
  is_active: number;
}

interface SessionRow extends SyncRow {
  order_id: string;
  table_id: string;
  rate_id: string;
  started_at: string;
  ended_at: string | null;
  pauses: string;
  amount: number | null;
  order_item_id: string | null;
}

function parseJson<T>(s: string, fallback: T): T {
  try {
    const v = JSON.parse(s) as T;
    return Array.isArray(fallback) && !Array.isArray(v) ? fallback : v;
  } catch {
    return fallback;
  }
}

const rateFromRow = (r: RateRow): TimeRate => ({
  ...syncMetaFromRow(r),
  name: r.name,
  productId: r.product_id,
  pricePerHour: r.price_per_hour,
  blockMinutes: r.block_minutes,
  minMinutes: r.min_minutes,
  windows: parseJson<TimeWindow[]>(r.windows, []),
  isActive: r.is_active === 1,
});

const sessionFromRow = (r: SessionRow): TimeSession => ({
  ...syncMetaFromRow(r),
  orderId: r.order_id,
  tableId: r.table_id,
  rateId: r.rate_id,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  pauses: parseJson<TimePause[]>(r.pauses, []),
  amount: r.amount,
  orderItemId: r.order_item_id,
});

const RATE_SELECT = `SELECT ${SYNC_SELECT}, name, product_id, price_per_hour, block_minutes, min_minutes, windows, is_active FROM time_rates`;
const SESSION_SELECT = `SELECT ${SYNC_SELECT}, order_id, table_id, rate_id, started_at, ended_at, pauses, amount, order_item_id FROM time_sessions`;

// ---------- Bảng giá ----------

export function listRates(): TimeRate[] {
  return (getDb().prepare(`${RATE_SELECT} WHERE deleted_at IS NULL ORDER BY name`).all() as unknown as RateRow[]).map(rateFromRow);
}

export function getRate(id: ID): TimeRate | null {
  const r = getDb().prepare(`${RATE_SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as RateRow | undefined;
  return r ? rateFromRow(r) : null;
}

function cleanRate(input: TimeRateInput): TimeRateInput {
  const clean: TimeRateInput = {
    name: input.name?.trim() ?? '',
    pricePerHour: input.pricePerHour,
    blockMinutes: input.blockMinutes,
    minMinutes: input.minMinutes,
    windows: (Array.isArray(input.windows) ? input.windows : []).map((w) => ({
      days: [...new Set(Array.isArray(w.days) ? w.days : [])].sort(),
      from: String(w.from ?? '').trim(),
      to: String(w.to ?? '').trim(),
      pricePerHour: w.pricePerHour,
    })),
    isActive: input.isActive !== false,
  };
  const err = timeRateError(clean);
  if (err) throw new Error(err);
  return clean;
}

const productName = (rateName: string) => `Tiền giờ · ${rateName}`;

/** id = null → tạo mới (kèm sản phẩm dịch vụ đơn vị "giờ"). */
export function saveRate(id: ID | null, raw: TimeRateInput): TimeRate {
  const input = cleanRate(raw);
  return transaction(() => {
    const db = getDb();
    const dup = db.prepare('SELECT id FROM time_rates WHERE deleted_at IS NULL AND lower(name) = lower(?) AND id IS NOT ?').get(input.name, id) as
      | { id: string }
      | undefined;
    if (dup) throw new Error(`Đã có bảng giá "${input.name}"`);
    const now = nowIso();
    const windows = JSON.stringify(input.windows);
    if (id) {
      const cur = getRate(id);
      if (!cur) throw new Error('Không tìm thấy bảng giá');
      db.prepare(
        `UPDATE time_rates SET name = ?, price_per_hour = ?, block_minutes = ?, min_minutes = ?, windows = ?, is_active = ?, ${BUMP} WHERE id = ?`,
      ).run(input.name, input.pricePerHour, input.blockMinutes, input.minMinutes, windows, input.isActive ? 1 : 0, now, getDeviceId(), id);
      db.prepare(`UPDATE products SET name = ?, sale_price = ?, ${BUMP} WHERE id = ?`).run(
        productName(input.name), input.pricePerHour, now, getDeviceId(), cur.productId,
      );
      return getRate(id)!;
    }
    const p = newSyncMeta();
    db.prepare(
      `INSERT INTO products (id, created_at, updated_at, deleted_at, version, device_id,
        sku, barcode, name, category_id, brand, unit, cost_price, sale_price, tracking_mode,
        warranty_months, stock_qty, min_stock_qty, is_active, specs, track_batches, is_service, pinned)
       VALUES (?, ?, ?, NULL, 1, ?, ?, NULL, ?, NULL, NULL, 'giờ', 0, ?, 'quantity', 0, 0, 0, 1, '{}', 0, 1, 0)`,
    ).run(p.id, p.createdAt, p.updatedAt, p.deviceId, `GIO-${p.id.slice(0, 8).toUpperCase()}`, productName(input.name), input.pricePerHour);
    const m = newSyncMeta();
    db.prepare(
      `INSERT INTO time_rates (id, created_at, updated_at, deleted_at, version, device_id,
        name, product_id, price_per_hour, block_minutes, min_minutes, windows, is_active)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(m.id, m.createdAt, m.updatedAt, m.deviceId, input.name, p.id, input.pricePerHour, input.blockMinutes, input.minMinutes, windows, input.isActive ? 1 : 0);
    return getRate(m.id)!;
  });
}

/** Xoá bảng giá: các phòng đang dùng thì bỏ gắn; phòng đang tính giờ theo bảng giá này thì chặn. */
export function removeRate(id: ID): void {
  transaction(() => {
    const db = getDb();
    const rate = getRate(id);
    if (!rate) throw new Error('Không tìm thấy bảng giá');
    const busy = db
      .prepare(
        `SELECT t.name FROM time_sessions s JOIN dining_tables t ON t.id = s.table_id
         WHERE s.rate_id = ? AND s.ended_at IS NULL AND s.deleted_at IS NULL LIMIT 1`,
      )
      .get(id) as { name: string } | undefined;
    if (busy) throw new Error(`${busy.name} đang tính giờ theo bảng giá này — dừng giờ trước khi xoá`);
    const now = nowIso();
    db.prepare(`UPDATE dining_tables SET time_rate_id = NULL, ${BUMP} WHERE time_rate_id = ? AND deleted_at IS NULL`).run(now, getDeviceId(), id);
    db.prepare(`UPDATE time_rates SET deleted_at = ?, ${BUMP} WHERE id = ?`).run(now, now, getDeviceId(), id);
    db.prepare(`UPDATE products SET is_active = 0, ${BUMP} WHERE id = ?`).run(now, getDeviceId(), rate.productId);
  });
}

// ---------- Phiên tính giờ ----------

export function getSession(id: ID): TimeSession | null {
  const r = getDb().prepare(`${SESSION_SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as SessionRow | undefined;
  return r ? sessionFromRow(r) : null;
}

/** Phiên đang chạy / tạm dừng của bàn (hai máy cùng bấm lúc mất mạng → lấy phiên mới nhất). */
export function runningSession(tableId: ID): TimeSession | null {
  const r = getDb()
    .prepare(`${SESSION_SELECT} WHERE table_id = ? AND ended_at IS NULL AND deleted_at IS NULL ORDER BY started_at DESC LIMIT 1`)
    .get(tableId) as SessionRow | undefined;
  return r ? sessionFromRow(r) : null;
}

export function hasRunningSession(orderId: ID): boolean {
  return getDb().prepare('SELECT 1 FROM time_sessions WHERE order_id = ? AND ended_at IS NULL AND deleted_at IS NULL').get(orderId) !== undefined;
}

export const isPaused = (s: TimeSession) => s.pauses.some((p) => p.to === null);

/** Tiền tạm tính của phiên tới thời điểm `at` (mặc định bây giờ). */
export function sessionCharge(s: TimeSession, at = nowIso()): TimeCharge {
  const rate = getDb().prepare(`${RATE_SELECT} WHERE id = ?`).get(s.rateId) as RateRow | undefined; // kể cả bảng giá đã xoá
  if (!rate) return { minutes: 0, billedMinutes: 0, amount: 0 };
  return computeTimeCharge(rateFromRow(rate), s.startedAt, s.endedAt ?? at, s.pauses);
}

/** Bắt đầu phiên cho đơn của bàn (gọi trong transaction, đơn đã có). */
export function insertSession(orderId: ID, tableId: ID, rateId: ID, startedAt = nowIso()): TimeSession {
  const m = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO time_sessions (id, created_at, updated_at, deleted_at, version, device_id,
        order_id, table_id, rate_id, started_at, ended_at, pauses, amount, order_item_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, NULL, '[]', NULL, NULL)`,
    )
    .run(m.id, m.createdAt, m.updatedAt, m.deviceId, orderId, tableId, rateId, startedAt);
  return getSession(m.id)!;
}

function writePauses(id: ID, pauses: TimePause[]): void {
  getDb().prepare(`UPDATE time_sessions SET pauses = ?, ${BUMP} WHERE id = ?`).run(JSON.stringify(pauses), nowIso(), getDeviceId(), id);
}

export function pauseSession(s: TimeSession): void {
  if (isPaused(s)) throw new Error('Đang tạm dừng rồi');
  writePauses(s.id, [...s.pauses, { from: nowIso(), to: null }]);
}

export function resumeSession(s: TimeSession): void {
  if (!isPaused(s)) throw new Error('Giờ đang chạy');
  const now = nowIso();
  writePauses(
    s.id,
    s.pauses.map((p) => (p.to === null ? { ...p, to: now } : p)),
  );
}

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Dừng phiên: chốt tiền thành một dòng đơn (tên dòng ghi phòng + giờ vào/ra + số phút tính tiền).
 * Dưới 1 phút → 0đ, không thêm dòng. Gọi trong transaction; người gọi tự tính lại tổng đơn.
 */
export function closeSession(s: TimeSession, tableName: string, endAt = nowIso()): TimeCharge {
  const db = getDb();
  const ended = { ...s, endedAt: endAt, pauses: s.pauses.map((p) => (p.to === null ? { ...p, to: endAt } : p)) };
  const charge = sessionCharge(ended, endAt);
  let itemId: string | null = null;
  if (charge.amount > 0) {
    const rate = db.prepare('SELECT product_id FROM time_rates WHERE id = ?').get(s.rateId) as { product_id: string };
    const m = newSyncMeta();
    itemId = m.id;
    const name = `Tiền giờ ${tableName} · ${hhmm(s.startedAt)}–${hhmm(endAt)} (${formatMinutes(charge.billedMinutes)})`;
    db.prepare(
      `INSERT INTO order_items (id, created_at, updated_at, deleted_at, version, device_id,
        order_id, product_id, product_name, serial_id, qty, unit_price, discount, line_total, warranty_months, note, kitchen_sent_at, time_session_id)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, NULL, 1, ?, 0, ?, 0, NULL, NULL, ?)`,
    ).run(m.id, m.createdAt, m.updatedAt, m.deviceId, s.orderId, rate.product_id, name, charge.amount, charge.amount, s.id);
  }
  db.prepare(`UPDATE time_sessions SET ended_at = ?, pauses = ?, amount = ?, order_item_id = ?, ${BUMP} WHERE id = ?`).run(
    endAt, JSON.stringify(ended.pauses), charge.amount, itemId, nowIso(), getDeviceId(), s.id,
  );
  return charge;
}

/** Huỷ phiên không tính tiền (huỷ đơn của bàn). */
export function discardOpenSessions(orderId: ID): void {
  const now = nowIso();
  getDb()
    .prepare(`UPDATE time_sessions SET ended_at = ?, amount = 0, ${BUMP} WHERE order_id = ? AND ended_at IS NULL AND deleted_at IS NULL`)
    .run(now, now, getDeviceId(), orderId);
}

/** Bỏ dòng tiền giờ khỏi đơn → phiên của dòng đó cũng bỏ (không tính lại). */
export function dropSessionOfItem(itemId: ID): void {
  const now = nowIso();
  getDb().prepare(`UPDATE time_sessions SET deleted_at = ?, ${BUMP} WHERE order_item_id = ? AND deleted_at IS NULL`).run(now, now, getDeviceId(), itemId);
}
