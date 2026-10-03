import type { Db } from '../db/pool.js';

/** Ghi nhật ký thao tác — gọi trong cùng transaction với thay đổi để không lệch nhau. */
export async function audit(db: Db, actorId: string | null, action: string, entity: string, entityId: string | null, data?: unknown) {
  await db.query('INSERT INTO audit_logs (actor_id, action, entity, entity_id, data) VALUES ($1, $2, $3, $4, $5)', [
    actorId,
    action,
    entity,
    entityId,
    data === undefined ? null : JSON.stringify(data),
  ]);
}
