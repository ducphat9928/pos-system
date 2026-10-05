/**
 * Tiền vào tài khoản shop → thông báo đẩy tới các máy Android của shop để đọc loa khi app đang chạy nền / tắt màn hình
 * (app đang mở thì tự đọc qua bank-feed như desktop, phần Java bỏ qua tin này). Chỉ gói có loa đọc tiền (features.tts).
 * Máy chủ không biết đơn trên máy còn thiếu bao nhiêu → chỉ đọc "Đã nhận … đồng".
 */
import { bankVoiceClips } from '@pos/shared-types';
import { withTenant } from '../db/pool.js';
import { fcmConfigured, sendFcmData } from '../notify/fcm.js';

/** Trả về số máy đã gửi được. Không ném lỗi. */
export async function pushBankVoice(tenantId: string, amount: number, orderCode: string | null): Promise<number> {
  if (!fcmConfigured() || amount <= 0) return 0;
  try {
    const devices = await withTenant(tenantId, async (db) => {
      const r = await db.query<{ id: string; push_token: string }>(
        `SELECT i.id, i.push_token FROM pos_installations i
         JOIN subscriptions s ON s.tenant_id = i.tenant_id AND s.status <> 'cancelled'
         JOIN plans p ON p.id = s.plan_id
         WHERE i.tenant_id = $1 AND i.revoked_at IS NULL AND i.push_token IS NOT NULL AND (p.features->>'tts')::boolean`,
        [tenantId],
      );
      return r.rows;
    });
    if (!devices.length) return 0;
    const data = { type: 'bank', amount: String(amount), orderCode: orderCode ?? '', clips: bankVoiceClips(amount).join(',') };
    const results = await Promise.all(devices.map((d) => sendFcmData(d.push_token, data)));
    const invalid = devices.filter((_, i) => results[i] === 'invalid_token').map((d) => d.id);
    if (invalid.length) {
      await withTenant(tenantId, (db) =>
        db.query('UPDATE pos_installations SET push_token = NULL, push_token_at = NULL WHERE id = ANY($1::uuid[])', [invalid]),
      );
    }
    return results.filter((r) => r === 'sent').length;
  } catch (err) {
    console.warn('[push] báo tiền lỗi:', (err as Error).message);
    return 0;
  }
}
