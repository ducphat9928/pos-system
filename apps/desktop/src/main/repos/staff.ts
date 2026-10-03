import type { ID } from '@pos/shared-types';
import { getDb, newSyncMeta, transaction } from '../db/database';

/**
 * Chưa có đăng nhập: mọi đơn ghi cho nhân viên mặc định (chủ cửa hàng).
 * Khi làm đăng nhập, thay bằng nhân viên của phiên hiện tại.
 */
let currentStaffId: ID | null = null;

export function ensureDefaultStaff(): void {
  const db = getDb();
  const row = db.prepare("SELECT value FROM settings WHERE key = 'default_staff_id'").get() as { value: string } | undefined;
  if (row) {
    currentStaffId = row.value;
    return;
  }
  currentStaffId = transaction(() => {
    const meta = newSyncMeta();
    db.prepare(
      `INSERT INTO staff (id, created_at, updated_at, deleted_at, version, device_id, name, username, role, is_active)
       VALUES (?, ?, ?, NULL, 1, ?, 'Chủ cửa hàng', ?, 'owner', 1)`,
    ).run(meta.id, meta.createdAt, meta.updatedAt, meta.deviceId, `owner-${meta.deviceId.slice(0, 8)}`);
    db.prepare("INSERT INTO settings (key, value) VALUES ('default_staff_id', ?)").run(meta.id);
    return meta.id;
  });
}

export function getCurrentStaffId(): ID {
  if (!currentStaffId) throw new Error('Chưa khởi tạo nhân viên');
  return currentStaffId;
}
