/**
 * Webhook ngân hàng của từng shop (bước F): tiền bán hàng vào tài khoản của shop →
 * lưu pos_bank_events → máy POS của shop lấy về, tự xác nhận đơn HD… và đọc loa.
 */
import { createHash, randomBytes } from 'node:crypto';
import { pool, withTenant, type Db } from '../db/pool.js';
import type { BankEvent } from './ingest.js';
import { notifyTenant } from '../realtime/notify.js';
import { classifyDescription } from './match.js';

export const hashWebhookKey = (key: string) => createHash('sha256').update(key.trim()).digest('hex');

/** Nguồn nhận tiền vào: SePay gọi webhook, hoặc máy Android của shop đọc thông báo app ngân hàng (POST /pos/bank-notify). */
export type ShopBankSource = 'sepay' | 'android_notify';

export interface ShopWebhookInfo {
  configured: boolean;
  provider: ShopBankSource | null;
  keyHint: string | null;
  createdAt: Date | null;
  lastEventAt: Date | null;
}

export async function getShopWebhook(db: Db, tenantId: string): Promise<ShopWebhookInfo> {
  const r = await db.query<{ provider: ShopBankSource; key_hint: string | null; created_at: Date; last_event_at: Date | null }>(
    'SELECT provider, key_hint, created_at, last_event_at FROM tenant_bank_webhooks WHERE tenant_id = $1',
    [tenantId],
  );
  const w = r.rows[0];
  return w
    ? { configured: true, provider: w.provider, keyHint: w.key_hint, createdAt: w.created_at, lastEventAt: w.last_event_at }
    : { configured: false, provider: null, keyHint: null, createdAt: null, lastEventAt: null };
}

/** Cấp key mới (thay key cũ nếu có). Key chỉ trả về một lần — DB giữ SHA-256. */
export async function issueShopWebhookKey(db: Db, tenantId: string, adminId: string | null): Promise<string> {
  const key = `shk_${randomBytes(24).toString('base64url')}`;
  await db.query(
    `INSERT INTO tenant_bank_webhooks (tenant_id, provider, key_hash, key_hint, created_by)
     VALUES ($1, 'sepay', $2, $3, $4)
     ON CONFLICT (tenant_id) DO UPDATE SET provider = 'sepay', key_hash = excluded.key_hash, key_hint = excluded.key_hint,
       created_by = excluded.created_by, created_at = now(), last_event_at = NULL`,
    [tenantId, hashWebhookKey(key), key.slice(-4), adminId],
  );
  return key;
}

/** Chuyển shop sang nhận tiền qua thông báo app ngân hàng trên máy Android — key SePay cũ (nếu có) hết tác dụng. */
export async function setAndroidNotifySource(db: Db, tenantId: string, adminId: string | null): Promise<void> {
  await db.query(
    `INSERT INTO tenant_bank_webhooks (tenant_id, provider, key_hash, key_hint, created_by)
     VALUES ($1, 'android_notify', NULL, NULL, $2)
     ON CONFLICT (tenant_id) DO UPDATE SET provider = 'android_notify', key_hash = NULL, key_hint = NULL,
       created_by = excluded.created_by, created_at = now(), last_event_at = NULL`,
    [tenantId, adminId],
  );
}

export type ShopIngestResult =
  | { status: 'bad_key' }
  | { status: 'duplicate' | 'ignored' }
  | { status: 'recorded'; tenantId: string; orderCode: string | null };

export async function ingestShopBankEvent(apiKey: string, e: BankEvent, raw: unknown): Promise<ShopIngestResult> {
  // Bảng key không bật RLS: tìm shop trước, rồi mọi ghi chép trong ngữ cảnh shop đó.
  const found = await pool.query<{ tenant_id: string }>("SELECT tenant_id FROM tenant_bank_webhooks WHERE key_hash = $1 AND provider = 'sepay'", [
    hashWebhookKey(apiKey),
  ]);
  const tenantId = found.rows[0]?.tenant_id;
  if (!tenantId) return { status: 'bad_key' };
  return recordShopBankEvent(tenantId, e, raw);
}

/** Ghi tiền vào của shop (đã biết shop) — dùng chung cho SePay và thông báo Android. */
export async function recordShopBankEvent(tenantId: string, e: BankEvent, raw: unknown): Promise<ShopIngestResult> {
  await pool.query('UPDATE tenant_bank_webhooks SET last_event_at = now() WHERE tenant_id = $1', [tenantId]);

  if (e.direction !== 'in' || e.amount <= 0) return { status: 'ignored' }; // loa chỉ đọc tiền vào

  const m = classifyDescription(e.description);
  const orderCode = m.type === 'pos_order' ? m.code : null;
  return withTenant(tenantId, async (db) => {
    const ins = await db.query(
      `INSERT INTO pos_bank_events (tenant_id, provider, txn_id, amount, description, account_number, order_code, transacted_at, raw)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (tenant_id, provider, txn_id) DO NOTHING RETURNING id`,
      [tenantId, e.provider, e.txnId, e.amount, e.description, e.accountNumber, orderCode, e.transactedAt, JSON.stringify(raw)],
    );
    if (!ins.rowCount) return { status: 'duplicate' };
    await notifyTenant(db, tenantId, 'bank');
    return { status: 'recorded', tenantId, orderCode };
  });
}

export interface PosBankEventDto {
  id: number;
  amount: number;
  description: string;
  orderCode: string | null;
  accountNumber: string | null;
  transactedAt: Date;
}

/** Giao dịch mới hơn con trỏ `after` (chỉ trong 3 ngày gần nhất), cũ trước. */
export async function listPosBankEvents(db: Db, tenantId: string, after: number, limit: number): Promise<PosBankEventDto[]> {
  const r = await db.query<PosBankEventDto>(
    `SELECT id, amount, description, order_code AS "orderCode", account_number AS "accountNumber", transacted_at AS "transactedAt"
     FROM pos_bank_events
     WHERE tenant_id = $1 AND id > $2 AND created_at > now() - interval '3 days'
     ORDER BY id LIMIT $3`,
    [tenantId, after, limit],
  );
  return r.rows;
}
