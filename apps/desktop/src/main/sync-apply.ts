/**
 * Áp bản ghi kéo về từ cloud vào SQLite + gộp dữ liệu trùng khoá giữa các máy (bước M).
 *
 * Gộp khi hai máy cùng tạo một thứ lúc offline:
 *   products (SKU / mã vạch), product_serials (sản phẩm + serial), customers (SĐT), categories (tên + danh mục cha).
 * - Bản có created_at sớm hơn là bản gốc (bằng nhau → id nhỏ hơn): mọi máy tự tính ra cùng một kết quả.
 * - Bản thua bị xoá mềm + dirty để máy khác cũng nhận; dòng con (tồn kho, chi tiết đơn, serial…) trỏ sang bản gốc,
 *   cũng đánh dirty để đẩy lên. Ánh xạ id cũ → id gốc lưu ở sync_aliases để dòng con kéo về sau được trỏ lại.
 * - Tồn kho tính lại từ stock_movements nên sau khi gộp = tổng nhập/xuất của cả hai máy.
 * Trùng khoá không gộp được (vd mã đơn, tên đăng nhập nhân viên) → bỏ qua và đếm `conflicts`.
 */
import { getDb, nowIso, transaction } from './db/database';

/** Thứ tự cha → con (khoá ngoại). */
export const ENTITIES = [
  'categories',
  'products',
  'option_groups',
  'product_serials',
  'product_batches',
  'staff',
  'customers',
  'vouchers',
  'time_rates',
  'dining_tables',
  'orders',
  'time_sessions',
  'reservations',
  'order_items',
  'payments',
  'loyalty_points',
  'order_returns',
  'order_return_items',
  'stock_movements',
  'cash_entries',
] as const;
export type Entity = (typeof ENTITIES)[number];

/** Cột khoá ngoại → bảng được tham chiếu. */
const FOREIGN_KEYS: Partial<Record<Entity, Record<string, Entity>>> = {
  categories: { parent_id: 'categories' },
  products: { category_id: 'categories' },
  product_serials: { product_id: 'products' },
  product_batches: { product_id: 'products' },
  stock_movements: { product_id: 'products', serial_id: 'product_serials', batch_id: 'product_batches' },
  order_items: { product_id: 'products', serial_id: 'product_serials' },
  orders: { customer_id: 'customers', staff_id: 'staff', table_id: 'dining_tables', voucher_id: 'vouchers' },
  vouchers: { customer_id: 'customers' },
  time_rates: { product_id: 'products' },
  dining_tables: { time_rate_id: 'time_rates' },
  time_sessions: { order_id: 'orders', table_id: 'dining_tables', rate_id: 'time_rates' },
  reservations: { customer_id: 'customers', table_id: 'dining_tables', order_id: 'orders' },
  cash_entries: { staff_id: 'staff' },
  loyalty_points: { customer_id: 'customers', order_id: 'orders' },
  order_returns: { order_id: 'orders', staff_id: 'staff' },
  order_return_items: { return_id: 'order_returns', product_id: 'products' },
};

/** Khoá dùng để nhận ra "cùng một thứ" (khớp unique index ở migrations, riêng categories theo tên). */
const MERGE_KEYS: Partial<Record<Entity, { cols: string[]; nullable?: string[] }[]>> = {
  categories: [{ cols: ['name', 'parent_id'], nullable: ['parent_id'] }],
  products: [{ cols: ['sku'] }, { cols: ['barcode'] }],
  product_serials: [{ cols: ['product_id', 'serial'] }],
  // Cùng sản phẩm + số lô + hạn dùng nhập ở hai máy = một lô
  product_batches: [{ cols: ['product_id', 'batch_no', 'expiry_date'], nullable: ['batch_no'] }],
  customers: [{ cols: ['phone'] }],
  // Hai máy cùng tạo "Bàn 1" = một bàn
  dining_tables: [{ cols: ['name'] }],
  // Hai máy cùng phát hành mã "KHAITRUONG" = một voucher (lượt dùng tính chung)
  vouchers: [{ cols: ['code'] }],
};

/** Cột hiển thị trong danh sách "đã gộp". */
const LABEL: Partial<Record<Entity, string>> = {
  categories: 'name',
  products: "sku || ' · ' || name",
  product_serials: 'serial',
  product_batches: "COALESCE(batch_no, 'không số') || ' · HSD ' || expiry_date",
  customers: "name || ' · ' || phone",
  dining_tables: 'name',
  vouchers: 'code',
};

/** Bảng con tham chiếu tới từng bảng (suy ra từ FOREIGN_KEYS). */
const CHILDREN = new Map<Entity, { entity: Entity; col: string }[]>();
for (const [child, fks] of Object.entries(FOREIGN_KEYS) as [Entity, Record<string, Entity>][]) {
  for (const [col, parent] of Object.entries(fks)) CHILDREN.set(parent, [...(CHILDREN.get(parent) ?? []), { entity: child, col }]);
}

const columnCache = new Map<Entity, string[]>();
export function columns(entity: Entity): string[] {
  let cols = columnCache.get(entity);
  if (!cols) {
    cols = (getDb().prepare(`PRAGMA table_info(${entity})`).all() as { name: string }[]).map((c) => c.name).filter((c) => c !== 'dirty');
    columnCache.set(entity, cols);
  }
  return cols;
}

type Row = Record<string, unknown>;

export interface ApplyResult {
  written: number;
  merged: number;
  conflicts: number;
}

/** Bản thắng khi trùng: tạo sớm hơn, bằng nhau thì id nhỏ hơn. */
function wins(a: { created_at: string; id: string }, b: { created_at: string; id: string }): boolean {
  return a.created_at < b.created_at || (a.created_at === b.created_at && a.id < b.id);
}

/** Id gốc sau các lần gộp (đi theo chuỗi alias). */
function resolveAlias(entity: Entity, id: string): string {
  const stmt = getDb().prepare('SELECT to_id FROM sync_aliases WHERE entity = ? AND from_id = ?');
  for (let i = 0; i < 10; i++) {
    const r = stmt.get(entity, id) as { to_id: string } | undefined;
    if (!r) break;
    id = r.to_id;
  }
  return id;
}

function addAlias(entity: Entity, fromId: string, toId: string): void {
  const db = getDb();
  const label = LABEL[entity] ? ((db.prepare(`SELECT ${LABEL[entity]} AS l FROM ${entity} WHERE id = ?`).get(toId) as { l: string } | undefined)?.l ?? null) : null;
  db.prepare(
    `INSERT INTO sync_aliases (entity, from_id, to_id, label, merged_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(entity, from_id) DO UPDATE SET to_id = excluded.to_id, label = excluded.label, merged_at = excluded.merged_at`,
  ).run(entity, fromId, toId, label, nowIso());
}

/** Bản ghi cục bộ còn hiệu lực trùng khoá với `row` (khác id). */
function findDuplicates(entity: Entity, row: Row): { id: string; created_at: string }[] {
  const keys = MERGE_KEYS[entity];
  if (!keys || row['deleted_at']) return [];
  const db = getDb();
  const found = new Map<string, { id: string; created_at: string }>();
  for (const { cols, nullable = [] } of keys) {
    if (cols.some((c) => !nullable.includes(c) && (row[c] === null || row[c] === undefined || row[c] === ''))) continue;
    const where = cols.map((c) => (row[c] === null || row[c] === undefined ? `${c} IS NULL` : `${c} = ?`));
    const params = cols.filter((c) => row[c] !== null && row[c] !== undefined).map((c) => row[c] as string | number);
    const rows = db
      .prepare(`SELECT id, created_at FROM ${entity} WHERE deleted_at IS NULL AND id <> ? AND ${where.join(' AND ')}`)
      .all(String(row['id']), ...params) as { id: string; created_at: string }[];
    for (const r of rows) found.set(r.id, r);
  }
  return [...found.values()];
}

/** Đánh dấu một dòng đã đổi trên máy này (để đẩy lên, và thắng bản cũ ở máy khác). */
const TOUCH = `updated_at = ?, version = version + 1, dirty = 1`;

/**
 * Gộp bản ghi cục bộ `loserId` vào `winnerId`: xoá mềm bản thua, ghi alias, trỏ dòng con sang bản gốc.
 * Dòng con cũng có khoá gộp (serial của sản phẩm bị gộp) được xử lý đệ quy.
 */
function mergeInto(entity: Entity, loserId: string, winnerId: string, touched: Set<string>): number {
  const db = getDb();
  const now = nowIso();
  let merged = 1;
  db.prepare(`UPDATE ${entity} SET deleted_at = COALESCE(deleted_at, ?), ${TOUCH} WHERE id = ?`).run(now, now, loserId);
  addAlias(entity, loserId, winnerId);
  if (entity === 'products') touched.add(loserId).add(winnerId);

  for (const { entity: child, col } of CHILDREN.get(entity) ?? []) {
    const ids = (db.prepare(`SELECT id FROM ${child} WHERE ${col} = ?`).all(loserId) as { id: string }[]).map((r) => r.id);
    for (const id of ids) {
      db.prepare(`UPDATE ${child} SET ${col} = ?, ${TOUCH} WHERE id = ?`).run(winnerId, now, id);
      if (child === 'stock_movements') touched.add(winnerId);
      // Dòng con vừa đổi khoá có thể trùng với dòng con của bản gốc (cùng serial) → gộp tiếp.
      if (MERGE_KEYS[child]) {
        const childRow = db.prepare(`SELECT * FROM ${child} WHERE id = ?`).get(id) as Row;
        for (const dup of findDuplicates(child, childRow)) {
          const me = { id, created_at: String(childRow['created_at']) };
          merged += wins(me, dup) ? mergeInto(child, dup.id, id, touched) : mergeInto(child, id, dup.id, touched);
          if (!wins(me, dup)) break;
        }
      }
    }
  }
  return merged;
}

/** Ghi một dòng (thêm mới hoặc ghi đè theo id). */
function upsert(entity: Entity, data: Row, dirty: boolean): void {
  const cols = columns(entity).filter((c) => c in data && !(entity === 'products' && c === 'stock_qty'));
  const values = cols.map((c) => {
    const v = data[c];
    return v === undefined ? null : typeof v === 'object' && v !== null ? JSON.stringify(v) : (v as string | number | null);
  });
  const update = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  getDb()
    .prepare(
      `INSERT INTO ${entity} (${cols.join(', ')}, dirty) VALUES (${cols.map(() => '?').join(', ')}, ${dirty ? 1 : 0})
       ON CONFLICT(id) DO UPDATE SET ${update.join(', ')}, dirty = ${dirty ? 1 : 0}`,
    )
    .run(...values);
}

/** Áp một trang bản ghi kéo về. */
export function applyPulled(rows: { entity: string; data: Row }[]): ApplyResult {
  const db = getDb();
  const order = new Map(ENTITIES.map((e, i) => [e, i]));
  const sorted = rows.filter((r) => order.has(r.entity as Entity)).sort((a, b) => order.get(a.entity as Entity)! - order.get(b.entity as Entity)!);
  const touchedProducts = new Set<string>();
  const result: ApplyResult = { written: 0, merged: 0, conflicts: 0 };

  // Trang kéo về có thể chứa dòng con trước khi có dòng cha (cha bị sửa sau → seq lớn hơn).
  // Tắt kiểm khoá ngoại trong lúc áp (PRAGMA chỉ đổi được ngoài transaction; code đồng bộ nên không xen lẫn).
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(() => {
      for (const { entity: e, data: incoming } of sorted) {
        const entity = e as Entity;
        const id = String(incoming['id'] ?? '');
        if (!id) continue;
        const local = db.prepare(`SELECT updated_at, version FROM ${entity} WHERE id = ?`).get(id) as { updated_at: string; version: number } | undefined;
        const remoteAt = String(incoming['updated_at']);
        const remoteVer = Number(incoming['version']);
        if (local && (local.updated_at > remoteAt || (local.updated_at === remoteAt && local.version >= remoteVer))) continue;

        const data: Row = { ...incoming };
        let dirty = false;
        const touch = () => {
          if (dirty) return;
          dirty = true;
          data['updated_at'] = nowIso();
          data['version'] = Math.max(remoteVer, local?.version ?? 0) + 1;
        };

        // Khoá ngoại trỏ tới bản đã bị gộp → trỏ sang bản gốc.
        for (const [col, parent] of Object.entries(FOREIGN_KEYS[entity] ?? {})) {
          const v = data[col];
          if (typeof v !== 'string') continue;
          const target = resolveAlias(parent, v);
          if (target !== v) {
            data[col] = target;
            touch();
          }
        }
        // Chính bản ghi này đã bị gộp trên máy này từ trước → giữ trạng thái đã xoá.
        if (!data['deleted_at'] && resolveAlias(entity, id) !== id) {
          data['deleted_at'] = nowIso();
          touch();
        }

        try {
          transaction(() => {
            let loser = false;
            for (const dup of findDuplicates(entity, data)) {
              if (wins({ id, created_at: String(data['created_at']) }, dup)) {
                result.merged += mergeInto(entity, dup.id, id, touchedProducts);
              } else {
                // Bản kéo về thua: ghi lại ở dạng đã xoá, dòng con trỏ sang bản cục bộ.
                data['deleted_at'] = nowIso();
                touch();
                upsert(entity, data, true);
                result.merged += mergeInto(entity, id, dup.id, touchedProducts);
                loser = true;
                break;
              }
            }
            if (!loser) upsert(entity, data, dirty);
          });
          result.written++;
          if (entity === 'products') touchedProducts.add(id);
          if (entity === 'stock_movements' && typeof data['product_id'] === 'string') touchedProducts.add(data['product_id']);
        } catch (err) {
          // Trùng khoá không gộp được (vd mã đơn trùng) → bỏ qua, báo số lượng.
          result.conflicts++;
          console.warn(`[sync] bỏ qua ${entity}/${id}:`, (err as Error).message);
        }
      }
      const recompute = db.prepare(
        `UPDATE products SET stock_qty = (SELECT COALESCE(SUM(qty_change), 0) FROM stock_movements m WHERE m.product_id = products.id AND m.deleted_at IS NULL)
         WHERE id = ?`,
      );
      for (const pid of touchedProducts) recompute.run(pid);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  return result;
}

export interface MergedItem {
  entity: Entity;
  label: string | null;
  mergedAt: string;
}

/** Các lần gộp gần nhất (thẻ "Đồng bộ cloud"). */
export function recentMerges(limit = 10): MergedItem[] {
  return (getDb()
    .prepare('SELECT entity, label, merged_at AS mergedAt FROM sync_aliases ORDER BY merged_at DESC LIMIT ?')
    .all(limit) as unknown as MergedItem[]);
}

export function mergeCount(): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM sync_aliases').get() as { n: number }).n;
}
