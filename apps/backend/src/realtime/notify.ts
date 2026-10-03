import type { Db } from '../db/pool.js';

export type PosEventType = 'bank' | 'license' | 'sync' | 'qr';
export const POS_EVENTS_CHANNEL = 'pos_events';

/**
 * Báo máy POS của shop qua WebSocket (src/realtime/index.ts). Gọi TRONG transaction đang ghi:
 * pg_notify chỉ phát khi commit → máy không bao giờ được đánh thức trước khi dữ liệu ghi xong.
 */
export async function notifyTenant(db: Db, tenantId: string, type: PosEventType): Promise<void> {
  await db.query('SELECT pg_notify($1, $2)', [POS_EVENTS_CHANNEL, JSON.stringify({ tenantId, type })]);
}
