/**
 * SMS dự phòng qua eSMS.vn (tin chăm sóc khách hàng — Brandname CSKH, SmsType 2).
 * Nội dung = `preview` của tin, bỏ dấu tiếng Việt (tin không dấu rẻ hơn, 160 ký tự/tin).
 * Lưu ý: tin CSKH phải khớp mẫu đã đăng ký Brandname với nhà mạng (eSMS báo lỗi 146 nếu sai mẫu) —
 * đăng ký 3 mẫu theo renderPreview() ở notify/index.ts.
 * Tài liệu: https://developers.esms.vn/en/esms-api/send-sms-api/send-otp-customer-care-message
 */
import { config } from '../config.js';

export const ESMS_URL = 'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/';

export function smsConfigured(): boolean {
  return !!(config.ESMS_API_KEY && config.ESMS_SECRET_KEY && config.ESMS_BRANDNAME);
}

/** "Đã nhận 99.000đ" → "Da nhan 99.000d" */
export function toSmsText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/→/g, '->');
}

/** 84912345678 → 0912345678 (định dạng eSMS hay dùng). */
export function toSmsPhone(znsPhone: string): string {
  return znsPhone.startsWith('84') ? `0${znsPhone.slice(2)}` : znsPhone;
}

export async function sendSms(
  http: typeof fetch,
  msg: { id: string; phone: string; text: string },
): Promise<{ ok: true; msgId: string | null } | { ok: false; error: string }> {
  try {
    const res = await http(ESMS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ApiKey: config.ESMS_API_KEY,
        SecretKey: config.ESMS_SECRET_KEY,
        Brandname: config.ESMS_BRANDNAME,
        SmsType: '2',
        Phone: toSmsPhone(msg.phone),
        Content: toSmsText(msg.text),
        IsUnicode: '0',
        Sandbox: config.ESMS_SANDBOX ? '1' : '0',
        // Chống gửi trùng phía eSMS (24 giờ) khi job thử lại
        RequestId: msg.id,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => ({}))) as { CodeResult?: string; SMSID?: string; ErrorMessage?: string };
    // 124 = RequestId đã gửi rồi → coi như thành công
    if (j.CodeResult === '100' || j.CodeResult === '124') return { ok: true, msgId: j.SMSID ?? null };
    return { ok: false, error: `eSMS ${j.CodeResult ?? res.status}: ${j.ErrorMessage ?? 'lỗi không rõ'}` };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
