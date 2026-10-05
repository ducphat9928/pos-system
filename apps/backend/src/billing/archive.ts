/**
 * Lưu trữ lạnh dữ liệu cloud (ADMIN_PLAN mục 11.2, bước 5 "Đóng băng"):
 * shop `archived` (H+180) → nén toàn bộ sync_records của shop vào tenant_archives rồi xoá khỏi bảng nóng.
 * Gia hạn (hoá đơn gói thu đủ) → giải nén, ghi lại (seq mới → máy POS kéo về lại được), đánh dấu đã khôi phục.
 * Bản lưu giữ tới 12 tháng kể từ ngày hết hạn gói (báo shop trước 30 và 7 ngày); quá hạn mà chưa khôi phục thì xoá.
 * Dữ liệu trên máy shop không bị đụng tới.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { PHASE_DAYS } from '@pos/shared-types';
import type { Db } from '../db/pool.js';
import { enqueueNotification, vnDate } from '../notify/index.js';
import { notifyTenant } from '../realtime/notify.js';

interface ArchivedRow {
  entity: string;
  id: string;
  data: unknown;
  updated_at: string;
  version: number;
  deleted_at: string | null;
  device_id: string;
}

export async function archiveTenant(db: Db, tenantId: string): Promise<{ rows: number; bytes: number } | null> {
  const r = await db.query<ArchivedRow>(
    'SELECT entity, id, data, updated_at, version, deleted_at, device_id FROM sync_records WHERE tenant_id = $1 ORDER BY seq FOR UPDATE',
    [tenantId],
  );
  if (!r.rowCount) return null;
  const raw = Buffer.from(JSON.stringify(r.rows), 'utf8');
  const payload = gzipSync(raw, { level: 9 });
  // Hạn xoá = ngày hết hạn gói + 12 tháng, chừa ít nhất 30 ngày để kịp báo shop (vd. Admin nén tay shop vừa hết hạn lâu)
  await db.query(
    `INSERT INTO tenant_archives (tenant_id, row_count, raw_bytes, payload, expires_at)
     VALUES ($1, $2, $3, $4, GREATEST(
       COALESCE((SELECT max(current_period_end) FROM subscriptions WHERE tenant_id = $1 AND status <> 'cancelled'), now()) + make_interval(days => $5),
       now() + interval '30 days'))`,
    [tenantId, r.rowCount, raw.length, payload, PHASE_DAYS.purgeAfter],
  );
  await db.query('DELETE FROM sync_records WHERE tenant_id = $1', [tenantId]);
  await db.query("INSERT INTO audit_logs (action, entity, entity_id, data) VALUES ('tenant.cloud_archive', 'tenant', $1, $2)", [
    tenantId,
    JSON.stringify({ rows: r.rowCount, rawBytes: raw.length, gzBytes: payload.length }),
  ]);
  return { rows: r.rowCount, bytes: payload.length };
}

/** Khôi phục mọi bản lưu chưa khôi phục của shop. Bản trên cloud mới hơn (nếu có) được giữ. */
export async function restoreTenant(db: Db, tenantId: string): Promise<number> {
  const archives = await db.query<{ id: string; payload: Buffer }>(
    'SELECT id, payload FROM tenant_archives WHERE tenant_id = $1 AND restored_at IS NULL ORDER BY created_at FOR UPDATE',
    [tenantId],
  );
  let restored = 0;
  for (const a of archives.rows) {
    const rows = JSON.parse(gunzipSync(a.payload).toString('utf8')) as ArchivedRow[];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const r = await db.query(
        `INSERT INTO sync_records (tenant_id, entity, id, data, updated_at, version, deleted_at, device_id)
         SELECT $1, x->>'entity', x->>'id', x->'data', (x->>'updated_at')::timestamptz, (x->>'version')::int,
                NULLIF(x->>'deleted_at', '')::timestamptz, x->>'device_id'
         FROM jsonb_array_elements($2::jsonb) x
         ON CONFLICT (tenant_id, entity, id) DO NOTHING`,
        [tenantId, JSON.stringify(chunk)],
      );
      restored += r.rowCount ?? 0;
    }
    await db.query('UPDATE tenant_archives SET restored_at = now() WHERE id = $1', [a.id]);
  }
  if (archives.rowCount) {
    await db.query("INSERT INTO audit_logs (action, entity, entity_id, data) VALUES ('tenant.cloud_restore', 'tenant', $1, $2)", [
      tenantId,
      JSON.stringify({ rows: restored }),
    ]);
    await notifyTenant(db, tenantId, 'sync');
  }
  return restored;
}

/** Mốc báo trước khi xoá (ngày). */
const PURGE_WARN_DAYS = [30, 7] as const;

/** Báo shop có bản lưu sắp bị xoá — mỗi mốc một lần (dedupe theo bản lưu + mốc). Trả về số tin đã xếp hàng. */
export async function warnUpcomingPurges(db: Db): Promise<number> {
  const due = await db.query<{ id: string; tenant_id: string; expires_at: Date }>(
    `SELECT id, tenant_id, expires_at FROM tenant_archives
     WHERE restored_at IS NULL AND expires_at > now() AND expires_at <= now() + make_interval(days => $1)`,
    [PURGE_WARN_DAYS[0]],
  );
  let n = 0;
  for (const a of due.rows) {
    const daysLeft = Math.ceil((a.expires_at.getTime() - Date.now()) / 86_400_000);
    // Mốc nhỏ nhất còn ≥ số ngày còn lại: còn 20 ngày → mốc 30, còn 5 ngày → mốc 7
    const mark = [...PURGE_WARN_DAYS].reverse().find((d) => daysLeft <= d)!;
    await enqueueNotification(db, {
      tenantId: a.tenant_id,
      template: 'data_purge',
      params: { purge_date: vnDate(a.expires_at), days_left: daysLeft },
      dedupeKey: `purge:${a.id}:${mark}`,
    });
    n++;
  }
  return n;
}

/** Job: lưu trữ shop vừa sang `archived`, báo trước khi xoá, xoá bản lưu quá hạn chưa khôi phục. */
export async function runArchiveJob(db: Db): Promise<{ archived: number; purged: number }> {
  const due = await db.query<{ id: string }>(
    "SELECT t.id FROM tenants t WHERE t.status = 'archived' AND EXISTS (SELECT 1 FROM sync_records s WHERE s.tenant_id = t.id)",
  );
  let archived = 0;
  for (const t of due.rows) if (await archiveTenant(db, t.id)) archived++;
  await warnUpcomingPurges(db);
  const purged = await db.query('DELETE FROM tenant_archives WHERE restored_at IS NULL AND expires_at < now()');
  return { archived, purged: purged.rowCount ?? 0 };
}

export async function cloudDataSummary(db: Db, tenantId: string) {
  const live = await db.query<{ entity: string; n: number; last: Date | null }>(
    'SELECT entity, count(*)::int AS n, max(received_at) AS last FROM sync_records WHERE tenant_id = $1 GROUP BY entity ORDER BY entity',
    [tenantId],
  );
  const archives = await db.query(
    `SELECT id, row_count AS "rowCount", raw_bytes AS "rawBytes", octet_length(payload) AS "gzBytes",
            created_at AS "createdAt", expires_at AS "expiresAt", restored_at AS "restoredAt"
     FROM tenant_archives WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [tenantId],
  );
  return {
    entities: live.rows.map((r) => ({ entity: r.entity, count: r.n })),
    total: live.rows.reduce((s, r) => s + r.n, 0),
    lastReceivedAt: live.rows.reduce<Date | null>((m, r) => (r.last && (!m || r.last > m) ? r.last : m), null),
    archives: archives.rows,
  };
}
