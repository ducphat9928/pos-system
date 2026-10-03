import type { Category } from '@pos/shared-types';
import type { CategoryInput } from '@shared/ipc';
import { getDb, newSyncMeta, SYNC_SELECT, syncMetaFromRow, type SyncRow } from '../db/database';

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

export function createCategory(input: CategoryInput): Category {
  const name = input.name.trim();
  if (!name) throw new Error('Tên danh mục không được để trống');
  const meta = newSyncMeta();
  getDb()
    .prepare(
      `INSERT INTO categories (id, created_at, updated_at, deleted_at, version, device_id, name, parent_id, sort_order)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, 0)`,
    )
    .run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, name, input.parentId);
  return { ...meta, name, parentId: input.parentId, sortOrder: 0 };
}
