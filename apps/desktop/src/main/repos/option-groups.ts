import { randomUUID } from 'node:crypto';
import { optionGroupError, type ID, type OptionGroup, type ProductOption } from '@pos/shared-types';
import type { OptionGroupInput } from '@shared/ipc';
import { getDb, getDeviceId, newSyncMeta, nowIso, SYNC_SELECT, syncMetaFromRow, transaction, type SyncRow } from '../db/database';

/**
 * Nhóm tuỳ chọn món (Size, Topping, Mức đường…). Lựa chọn + phạm vi áp dụng lưu JSON trong một dòng
 * → sửa nhóm là một bản ghi đồng bộ. Danh mục / món bị gộp khi đồng bộ (sync_aliases) được đổi sang id gốc lúc đọc.
 */

const BUMP = 'updated_at = ?, version = version + 1, device_id = ?, dirty = 1';

interface GroupRow extends SyncRow {
  name: string;
  required: number;
  multiple: number;
  max_select: number;
  options: string;
  category_ids: string;
  product_ids: string;
  sort_order: number;
  is_active: number;
}

const SELECT = `SELECT ${SYNC_SELECT}, name, required, multiple, max_select, options, category_ids, product_ids, sort_order, is_active FROM option_groups`;

function parseIds(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseOptions(json: string): ProductOption[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as ProductOption[]) : [];
  } catch {
    return [];
  }
}

/** id cũ → id gốc theo sync_aliases (bỏ trùng). */
function resolveIds(entity: 'categories' | 'products', ids: string[]): string[] {
  if (!ids.length) return ids;
  const stmt = getDb().prepare('SELECT to_id FROM sync_aliases WHERE entity = ? AND from_id = ?');
  const out = ids.map((id) => {
    for (let i = 0; i < 10; i++) {
      const r = stmt.get(entity, id) as { to_id: string } | undefined;
      if (!r) break;
      id = r.to_id;
    }
    return id;
  });
  return [...new Set(out)];
}

function fromRow(r: GroupRow): OptionGroup {
  return {
    ...syncMetaFromRow(r),
    name: r.name,
    required: r.required === 1,
    multiple: r.multiple === 1,
    maxSelect: r.max_select,
    options: parseOptions(r.options),
    categoryIds: resolveIds('categories', parseIds(r.category_ids)),
    productIds: resolveIds('products', parseIds(r.product_ids)),
    sortOrder: r.sort_order,
    isActive: r.is_active === 1,
  };
}

export function listOptionGroups(): OptionGroup[] {
  const rows = getDb().prepare(`${SELECT} WHERE deleted_at IS NULL ORDER BY sort_order, created_at`).all() as unknown as GroupRow[];
  return rows.map(fromRow);
}

function getOptionGroup(id: ID): OptionGroup | null {
  const row = getDb().prepare(`${SELECT} WHERE id = ? AND deleted_at IS NULL`).get(id) as GroupRow | undefined;
  return row ? fromRow(row) : null;
}

function cleanInput(raw: OptionGroupInput): OptionGroupInput {
  const input: OptionGroupInput = {
    name: String(raw.name ?? '').trim(),
    required: !!raw.required,
    multiple: !!raw.multiple,
    maxSelect: raw.multiple ? Number(raw.maxSelect ?? 0) : 0,
    options: (Array.isArray(raw.options) ? raw.options : []).map((o) => ({
      id: typeof o.id === 'string' && o.id ? o.id.slice(0, 64) : randomUUID(),
      name: String(o.name ?? '').trim(),
      price: Number(o.price),
      isDefault: !!o.isDefault,
    })),
    categoryIds: [...new Set((Array.isArray(raw.categoryIds) ? raw.categoryIds : []).filter((x) => typeof x === 'string'))],
    productIds: [...new Set((Array.isArray(raw.productIds) ? raw.productIds : []).filter((x) => typeof x === 'string'))],
    isActive: raw.isActive !== false,
  };
  const err = optionGroupError(input);
  if (err) throw new Error(err);
  return input;
}

export function saveOptionGroup(id: ID | null, raw: OptionGroupInput): OptionGroup {
  const input = cleanInput(raw);
  return transaction(() => {
    const db = getDb();
    const dup = db.prepare('SELECT 1 FROM option_groups WHERE deleted_at IS NULL AND lower(name) = lower(?) AND id IS NOT ?').get(input.name, id);
    if (dup) throw new Error(`Đã có nhóm "${input.name}"`);
    const cols = [
      input.name,
      input.required ? 1 : 0,
      input.multiple ? 1 : 0,
      input.maxSelect,
      JSON.stringify(input.options),
      JSON.stringify(input.categoryIds),
      JSON.stringify(input.productIds),
      input.isActive ? 1 : 0,
    ] as const;
    if (id) {
      if (!getOptionGroup(id)) throw new Error('Không tìm thấy nhóm tuỳ chọn');
      db.prepare(
        `UPDATE option_groups SET name = ?, required = ?, multiple = ?, max_select = ?, options = ?, category_ids = ?, product_ids = ?, is_active = ?, ${BUMP}
         WHERE id = ?`,
      ).run(...cols, nowIso(), getDeviceId(), id);
      return getOptionGroup(id)!;
    }
    const m = newSyncMeta();
    const { next } = db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM option_groups WHERE deleted_at IS NULL').get() as { next: number };
    db.prepare(
      `INSERT INTO option_groups (id, created_at, updated_at, deleted_at, version, device_id,
         name, required, multiple, max_select, options, category_ids, product_ids, is_active, sort_order)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(m.id, m.createdAt, m.updatedAt, m.deviceId, ...cols, next);
    return getOptionGroup(m.id)!;
  });
}

/** Xoá nhóm — đơn cũ vẫn giữ tuỳ chọn đã chụp lại trên dòng đơn. */
export function removeOptionGroup(id: ID): void {
  const now = nowIso();
  const r = getDb().prepare(`UPDATE option_groups SET deleted_at = ?, ${BUMP} WHERE id = ? AND deleted_at IS NULL`).run(now, now, getDeviceId(), id);
  if (r.changes === 0) throw new Error('Không tìm thấy nhóm tuỳ chọn');
}

export function reorderOptionGroups(ids: ID[]): void {
  if (!Array.isArray(ids) || ids.length > 1000) throw new Error('Danh sách nhóm không hợp lệ');
  transaction(() => {
    const now = nowIso();
    const stmt = getDb().prepare(`UPDATE option_groups SET sort_order = ?, ${BUMP} WHERE id = ? AND deleted_at IS NULL AND sort_order IS NOT ?`);
    ids.forEach((id, i) => stmt.run(i, now, getDeviceId(), id, i));
  });
}
