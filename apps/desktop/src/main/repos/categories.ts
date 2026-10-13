import type { Category, ID } from '@pos/shared-types';
import type { CategoryInput, CategoryView } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';

const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';

interface CategoryRow extends SyncRow {
  name: string;
  parent_id: string | null;
  sort_order: number;
}

function fromRow(row: CategoryRow): Category {
  return { ...syncMetaFromRow(row), name: row.name, parentId: row.parent_id, sortOrder: row.sort_order };
}

export function listCategories(): Category[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT}, name, parent_id, sort_order FROM categories
       WHERE deleted_at IS NULL ORDER BY sort_order, name COLLATE NOCASE`,
    )
    .all() as unknown as CategoryRow[];
  return rows.map(fromRow);
}

export function listCategoriesWithCounts(): CategoryView[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SYNC_SELECT}, name, parent_id, sort_order,
         (SELECT COUNT(*) FROM products p WHERE p.category_id = categories.id AND p.deleted_at IS NULL) AS product_count
       FROM categories WHERE deleted_at IS NULL ORDER BY sort_order, name COLLATE NOCASE`,
    )
    .all() as unknown as (CategoryRow & { product_count: number })[];
  return rows.map((r) => ({ ...fromRow(r), productCount: r.product_count }));
}

function getCategory(id: ID): Category | null {
  const row = getDb().prepare(`SELECT ${SYNC_SELECT}, name, parent_id, sort_order FROM categories WHERE id = ? AND deleted_at IS NULL`).get(id) as
    | CategoryRow
    | undefined;
  return row ? fromRow(row) : null;
}

function cleanName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new Error('Tên danh mục không được để trống');
  if (name.length > 60) throw new Error('Tên danh mục tối đa 60 ký tự');
  return name;
}

/** Cùng tên + cùng danh mục cha = trùng (đồng bộ cũng gộp theo khoá này). */
function assertNameFree(name: string, parentId: ID | null, exceptId: ID | null): void {
  const dup = getDb()
    .prepare('SELECT 1 FROM categories WHERE deleted_at IS NULL AND lower(name) = lower(?) AND parent_id IS ? AND id IS NOT ?')
    .get(name, parentId, exceptId);
  if (dup) throw new Error(`Đã có danh mục "${name}"`);
}

export function createCategory(input: CategoryInput): Category {
  const name = cleanName(input.name);
  return transaction(() => {
    assertNameFree(name, input.parentId, null);
    const meta = newSyncMeta();
    // Danh mục mới xếp cuối
    const { next } = getDb().prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM categories WHERE deleted_at IS NULL').get() as { next: number };
    getDb()
      .prepare(
        `INSERT INTO categories (id, created_at, updated_at, deleted_at, version, device_id, name, parent_id, sort_order)
         VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?)`,
      )
      .run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, name, input.parentId, next);
    return { ...meta, name, parentId: input.parentId, sortOrder: next };
  });
}

export function renameCategory(id: ID, rawName: string): Category {
  const name = cleanName(rawName);
  return transaction(() => {
    const cur = getCategory(id);
    if (!cur) throw new Error('Không tìm thấy danh mục');
    if (cur.name === name) return cur;
    assertNameFree(name, cur.parentId, id);
    getDb().prepare(`UPDATE categories SET name = ?, ${BUMP} WHERE id = ?`).run(name, nowIso(), getDeviceId(), id);
    return getCategory(id)!;
  });
}

/** Xoá mềm danh mục; sản phẩm trong đó thành "chưa phân loại", nhóm tuỳ chọn thôi gắn danh mục này. */
export function removeCategory(id: ID): void {
  transaction(() => {
    const db = getDb();
    if (!getCategory(id)) throw new Error('Không tìm thấy danh mục');
    const now = nowIso();
    const dev = getDeviceId();
    db.prepare(`UPDATE products SET category_id = NULL, ${BUMP} WHERE category_id = ? AND deleted_at IS NULL`).run(now, dev, id);
    db.prepare(`UPDATE categories SET parent_id = NULL, ${BUMP} WHERE parent_id = ? AND deleted_at IS NULL`).run(now, dev, id);
    const groups = db
      .prepare(`SELECT id, category_ids FROM option_groups WHERE deleted_at IS NULL AND instr(category_ids, ?) > 0`)
      .all(id) as { id: string; category_ids: string }[];
    const setIds = db.prepare(`UPDATE option_groups SET category_ids = ?, ${BUMP} WHERE id = ?`);
    for (const g of groups) {
      const ids = (JSON.parse(g.category_ids) as string[]).filter((x) => x !== id);
      setIds.run(JSON.stringify(ids), now, dev, g.id);
    }
    db.prepare(`UPDATE categories SET deleted_at = ?, ${BUMP} WHERE id = ?`).run(now, now, dev, id);
  });
}

/** Ghi lại sort_order theo thứ tự ids (chỉ dòng đổi chỗ mới đánh dirty). */
export function reorderCategories(ids: ID[]): void {
  if (!Array.isArray(ids) || ids.length > 1000) throw new Error('Danh sách danh mục không hợp lệ');
  transaction(() => {
    const now = nowIso();
    const stmt = getDb().prepare(`UPDATE categories SET sort_order = ?, ${BUMP} WHERE id = ? AND deleted_at IS NULL AND sort_order IS NOT ?`);
    ids.forEach((id, i) => stmt.run(i, now, getDeviceId(), id, i));
  });
}
