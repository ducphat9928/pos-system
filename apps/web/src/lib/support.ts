import 'server-only';
import { backend } from './backend';

/** Hồ sơ nhà cung cấp (Admin → Hồ sơ nhà cung cấp) — dùng chung cho landing, cổng chủ shop, trang lỗi. */
export interface SupportInfo {
  name: string | null;
  phone: string | null;
  /** Link Zalo (đã đổi số → https://zalo.me/84…). */
  zalo: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  facebook: string | null;
  hours: string | null;
}

export const EMPTY_SUPPORT: SupportInfo = { name: null, phone: null, zalo: null, email: null, address: null, website: null, facebook: null, hours: null };

/** Đọc hồ sơ từ backend; backend chưa chạy → rỗng (ẩn liên hệ, không làm hỏng trang). */
export async function getSupport(): Promise<SupportInfo> {
  try {
    return await backend<SupportInfo>('/public/support', { auth: false });
  } catch {
    return EMPTY_SUPPORT;
  }
}
