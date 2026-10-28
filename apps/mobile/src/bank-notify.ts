/**
 * Nguồn nhận tiền "Máy Android (MB)": máy này đọc thông báo biến động số dư của app MB Bank → phần Java
 * (BankNotifyService.java) gửi nguyên văn lên máy chủ, kể cả khi app chạy nền. Admin chọn nguồn này cho shop
 * (Web Admin → Cửa hàng → Kết nối ngân hàng); máy chủ trả 409 nếu shop đang dùng SePay.
 * Bật/tắt theo từng máy (localStorage); máy chủ + license chép sang phần Java mỗi lần mở app / quay lại app.
 */
import { pos } from './api';
import { BankNotify, isNative } from './native';

const KEY = 'pos.bankNotify';

export function bankNotifyEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export async function setBankNotifyEnabled(enabled: boolean): Promise<void> {
  try {
    if (enabled) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* chế độ riêng tư */
  }
  await syncBankNotify();
}

/** Chép cài đặt + license xuống phần Java (đăng xuất / đổi shop → phần Java thôi gửi bằng license cũ). */
export async function syncBankNotify(): Promise<void> {
  if (!isNative) return;
  try {
    const c = await pos.app.connection();
    await BankNotify.configure({
      enabled: bankNotifyEnabled() && !!c,
      serverUrl: c?.serverUrl ?? null,
      token: c?.token ?? null,
      deviceId: c?.deviceId ?? null,
    });
  } catch (err) {
    console.warn('[bank-notify] không cấu hình được', err);
  }
}
