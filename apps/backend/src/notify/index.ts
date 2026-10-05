/**
 * Tin nhắn tới chủ shop qua Zalo ZNS, dự phòng bằng SMS (eSMS.vn) — hàng đợi `notifications`.
 *
 * Luồng: nghiệp vụ gọi enqueueNotification(db, …) TRONG transaction (dedupe_key chống trùng) →
 * job mỗi phút gọi sendQueued() → gửi ZNS.
 * - ZNS lỗi hẳn (3 lần) → tạo thêm một tin SMS (channel 'sms', dedupe_key + ':sms') gửi ở lượt sau.
 * - Chưa cấu hình Zalo / chưa có ID mẫu → chuyển thẳng tin đó sang SMS.
 * - Không có kênh nào được cấu hình → `skipped` (Admin vẫn xem được nội dung).
 *
 * Mẫu ZNS phải được Zalo duyệt trước, với đúng các tham số dưới đây (template_data):
 *   renewal_reminder: shop_name, invoice_code, amount, due_date
 *   payment_thanks:   shop_name, invoice_code, amount, period_end
 *   overdue:          shop_name, status, period_end
 *   data_purge:       shop_name, purge_date, days_left
 */
import { config } from '../config.js';
import { withAdmin, type Db } from '../db/pool.js';
import { sendSms, smsConfigured } from './sms.js';

export type NotificationTemplate = 'renewal_reminder' | 'payment_thanks' | 'overdue' | 'data_purge';

const TEMPLATE_ID: Record<NotificationTemplate, () => string> = {
  renewal_reminder: () => config.ZNS_TEMPLATE_RENEWAL,
  payment_thanks: () => config.ZNS_TEMPLATE_PAID,
  overdue: () => config.ZNS_TEMPLATE_OVERDUE,
  data_purge: () => config.ZNS_TEMPLATE_PURGE,
};

const vnd = (n: unknown) => `${Number(n ?? 0).toLocaleString('vi-VN')}đ`;

/** Nội dung đọc được (hiện trên Admin; bỏ dấu thành nội dung SMS dự phòng — xem notify/sms.ts). */
export function renderPreview(template: NotificationTemplate, p: Record<string, unknown>): string {
  switch (template) {
    case 'renewal_reminder':
      return `${p['shop_name']}: gói phần mềm POS sắp hết hạn. Hoá đơn ${p['invoice_code']} ${vnd(p['amount'])}, hạn ${p['due_date']}. Quét VietQR trong app (Cài đặt → Gia hạn) để gia hạn.`;
    case 'payment_thanks':
      return `${p['shop_name']}: đã nhận ${vnd(p['amount'])} cho hoá đơn ${p['invoice_code']}. Gói dùng đến ${p['period_end']}. Cảm ơn quý khách!`;
    case 'overdue':
      return `${p['shop_name']}: gói phần mềm POS đã hết hạn từ ${p['period_end']} (${p['status']}). Gia hạn ngay trong app để tránh bị khoá bán hàng.`;
    case 'data_purge':
      return `${p['shop_name']}: dữ liệu bán hàng lưu trên cloud sẽ bị xoá vào ngày ${p['purge_date']} (còn ${p['days_left']} ngày) do gói đã hết hạn 12 tháng. Gia hạn trước ngày này để giữ lại dữ liệu.`;
  }
}

/** 0912345678 / +84 912 345 678 → 84912345678 (định dạng ZNS). null nếu không phải số di động VN. */
export function toZnsPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = `84${d.slice(1)}`;
  return /^84[35789]\d{8}$/.test(d) ? d : null;
}

export const vnDate = (d: Date | string) => new Date(d).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

export async function enqueueNotification(
  db: Db,
  n: { tenantId: string; template: NotificationTemplate; params: Record<string, unknown>; dedupeKey: string },
): Promise<void> {
  const t = await db.query<{ name: string; phone: string | null }>('SELECT name, phone FROM tenants WHERE id = $1', [n.tenantId]);
  if (!t.rows[0]) return;
  const params = { shop_name: t.rows[0].name, ...n.params };
  const phone = toZnsPhone(t.rows[0].phone);
  await db.query(
    `INSERT INTO notifications (tenant_id, template, phone, params, preview, status, error, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      n.tenantId,
      n.template,
      phone,
      JSON.stringify(params),
      renderPreview(n.template, params),
      phone ? 'queued' : 'skipped',
      phone ? null : 'Shop chưa có số điện thoại di động hợp lệ',
      n.dedupeKey,
    ],
  );
}

// ---------- Gửi ZNS ----------

type FetchFn = typeof fetch;
let http: FetchFn = (...a) => fetch(...a);
/** Cho test thay HTTP (không gọi Zalo thật). */
export function setNotifyHttp(fn: FetchFn | null): void {
  http = fn ?? ((...a) => fetch(...a));
}

export function znsConfigured(): boolean {
  return !!(config.ZALO_APP_ID && config.ZALO_APP_SECRET && config.ZALO_REFRESH_TOKEN);
}

/** Access token OA còn hạn (tự làm mới; refresh token mới lưu lại DB vì Zalo xoay vòng mỗi lần dùng). */
async function accessToken(db: Db): Promise<string> {
  const r = await db.query<{ access_token: string | null; refresh_token: string; expires_at: Date | null }>(
    "SELECT access_token, refresh_token, expires_at FROM integration_tokens WHERE name = 'zalo_oa' FOR UPDATE",
  );
  const row = r.rows[0];
  if (row?.access_token && row.expires_at && row.expires_at.getTime() > Date.now() + 5 * 60_000) return row.access_token;

  const res = await http('https://oauth.zaloapp.com/v4/oa/access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', secret_key: config.ZALO_APP_SECRET },
    body: new URLSearchParams({ refresh_token: row?.refresh_token ?? config.ZALO_REFRESH_TOKEN, app_id: config.ZALO_APP_ID, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: string | number; error_name?: string; message?: string };
  if (!j.access_token || !j.refresh_token) throw new Error(`Không làm mới được token Zalo: ${j.error_name ?? j.message ?? res.status}`);
  await db.query(
    `INSERT INTO integration_tokens (name, access_token, refresh_token, expires_at, updated_at)
     VALUES ('zalo_oa', $1, $2, now() + make_interval(secs => $3), now())
     ON CONFLICT (name) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token,
       expires_at = excluded.expires_at, updated_at = now()`,
    [j.access_token, j.refresh_token, Number(j.expires_in ?? 90_000)],
  );
  return j.access_token;
}

const MAX_ATTEMPTS = 3;

type QueuedRow = {
  id: string;
  channel: 'zns' | 'sms';
  template: NotificationTemplate;
  phone: string;
  params: Record<string, unknown>;
  preview: string;
  attempts: number;
  dedupe_key: string;
};

async function markResult(db: Db, n: QueuedRow, ok: boolean, msgId: string | null, error: string): Promise<'sent' | 'failed' | 'retry'> {
  if (ok) {
    await db.query("UPDATE notifications SET status = 'sent', sent_at = now(), attempts = attempts + 1, provider_msg_id = $2, error = NULL WHERE id = $1", [
      n.id,
      msgId,
    ]);
    return 'sent';
  }
  const final = n.attempts + 1 >= MAX_ATTEMPTS;
  await db.query('UPDATE notifications SET status = $2, attempts = attempts + 1, error = $3 WHERE id = $1', [n.id, final ? 'failed' : 'queued', error]);
  return final ? 'failed' : 'retry';
}

/** ZNS lỗi hẳn → thêm một tin SMS cùng nội dung (gửi ở lượt sau). */
async function queueSmsFallback(db: Db, n: QueuedRow): Promise<void> {
  if (!smsConfigured()) return;
  await db.query(
    `INSERT INTO notifications (tenant_id, channel, template, phone, params, preview, status, dedupe_key)
     SELECT tenant_id, 'sms', template, phone, params, preview, 'queued', dedupe_key || ':sms' FROM notifications WHERE id = $1
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [n.id],
  );
}

/** Gửi các tin đang chờ. Trả về số tin theo kết quả. */
export async function sendQueued(limit = 20): Promise<{ sent: number; failed: number; skipped: number }> {
  return withAdmin(async (db) => {
    const out = { sent: 0, failed: 0, skipped: 0 };
    const rows = await db.query<QueuedRow>(
      "SELECT id, channel, template, phone, params, preview, attempts, dedupe_key FROM notifications WHERE status = 'queued' ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED",
      [limit],
    );
    if (!rows.rowCount) return out;
    const sms = rows.rows.filter((r) => r.channel === 'sms');
    const zns = rows.rows.filter((r) => r.channel === 'zns');

    /** Tin ZNS không gửi được bằng Zalo (chưa cấu hình / thiếu mẫu): chuyển sang SMS nếu có, không thì bỏ qua. */
    const divert = async (n: QueuedRow, reason: string) => {
      if (smsConfigured()) {
        await db.query("UPDATE notifications SET channel = 'sms', error = $2 WHERE id = $1", [n.id, `${reason} → gửi SMS`]);
        sms.push({ ...n, channel: 'sms' });
      } else {
        await db.query("UPDATE notifications SET status = 'skipped', error = $2 WHERE id = $1", [n.id, reason]);
        out.skipped++;
      }
    };

    if (zns.length && !znsConfigured()) {
      for (const n of zns) await divert(n, 'Chưa cấu hình Zalo ZNS');
    } else if (zns.length) {
      let token: string | null = null;
      try {
        token = await accessToken(db);
      } catch (err) {
        // Lỗi token: giữ tin trong hàng đợi, lần sau thử lại
        console.error('[notify]', (err as Error).message);
      }
      for (const n of token ? zns : []) {
        const templateId = TEMPLATE_ID[n.template]();
        if (!templateId) {
          await divert(n, `Chưa có ID mẫu ZNS cho ${n.template}`);
          continue;
        }
        let ok = false;
        let msgId: string | null = null;
        let error: string;
        try {
          const res = await http('https://business.openapi.zalo.me/message/template', {
            method: 'POST',
            headers: { 'content-type': 'application/json', access_token: token! },
            body: JSON.stringify({ phone: n.phone, template_id: templateId, template_data: n.params, tracking_id: n.id }),
            signal: AbortSignal.timeout(15_000),
          });
          const j = (await res.json().catch(() => ({}))) as { error?: number; message?: string; data?: { msg_id?: string } };
          ok = j.error === 0;
          msgId = j.data?.msg_id ?? null;
          error = `${j.error ?? res.status}: ${j.message ?? 'lỗi không rõ'}`;
        } catch (err) {
          error = (err as Error).message;
        }
        const r = await markResult(db, n, ok, msgId, error);
        if (r === 'sent') out.sent++;
        if (r === 'failed') {
          out.failed++;
          await queueSmsFallback(db, n);
        }
      }
    }

    for (const n of sms) {
      if (!smsConfigured()) {
        await db.query("UPDATE notifications SET status = 'skipped', error = 'Chưa cấu hình SMS (eSMS)' WHERE id = $1", [n.id]);
        out.skipped++;
        continue;
      }
      const res = await sendSms(http, { id: n.id, phone: n.phone, text: n.preview });
      const r = await markResult(db, n, res.ok, res.ok ? res.msgId : null, res.ok ? '' : res.error);
      if (r === 'sent') out.sent++;
      if (r === 'failed') out.failed++;
    }
    return out;
  });
}

let timer: NodeJS.Timeout | null = null;
export function startNotificationJob(): void {
  if (timer) return;
  timer = setInterval(() => {
    void sendQueued().catch((err: Error) => console.error('[notify] job lỗi:', err.message));
  }, 60_000);
}
