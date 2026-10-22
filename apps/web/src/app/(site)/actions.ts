'use server';

import { BackendError, backend } from '@/lib/backend';
import { clientIpHeader } from '@/lib/client-ip';

export interface LeadInput {
  name: string;
  phone: string;
  shopName: string;
  address: string;
  shopType: string;
  need: 'trial' | 'quote' | 'consult';
  message: string;
  source: string;
  /** Ô bẫy chống bot — người thật để trống. */
  website: string;
}

export type LeadResult = { ok: true } | { ok: false; error: string; fields?: Record<string, string> };

/** Form "Dùng thử / Nhận báo giá" → backend /public/leads (kèm IP khách để chống spam theo IP). */
export async function submitLead(input: LeadInput): Promise<LeadResult> {
  try {
    await backend('/public/leads', {
      method: 'POST',
      auth: false,
      headers: await clientIpHeader(),
      body: {
        name: input.name,
        phone: input.phone,
        shopName: input.shopName || null,
        address: input.address || null,
        shopType: input.shopType || null,
        need: input.need,
        message: input.message || null,
        source: input.source || null,
        website: input.website || undefined,
      },
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof BackendError) {
      const fields = Object.fromEntries((err.issues ?? []).map((i) => [i.path, i.message]));
      return { ok: false, error: err.status === 400 ? 'Kiểm tra lại thông tin bên dưới' : err.message, fields };
    }
    return { ok: false, error: 'Chưa gửi được — vui lòng thử lại hoặc nhắn Zalo cho chúng tôi' };
  }
}
