/**
 * Đăng nhập Zalo trong app mobile: trang chuyển sang Zalo rồi quay về /app/?zalo_ticket=… (hoặc zalo_linked / zalo_error).
 * Địa chỉ máy chủ đang nhập ở màn đăng nhập được giữ qua lượt chuyển trang bằng sessionStorage.
 */
const SERVER_KEY = 'pos.zaloServer';

export const returnUrl = () => new URL(import.meta.env.BASE_URL, location.origin).toString();

export function rememberServer(url: string): void {
  try {
    sessionStorage.setItem(SERVER_KEY, url);
  } catch {
    /* chế độ riêng tư */
  }
}

export function rememberedServer(): string | undefined {
  try {
    return sessionStorage.getItem(SERVER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Đọc rồi xoá tham số Zalo trên địa chỉ (tải lại trang không chạy lại). */
export function takeZaloParams(): { ticket: string | null; error: string | null; linked: boolean } {
  const u = new URL(location.href);
  const out = { ticket: u.searchParams.get('zalo_ticket'), error: u.searchParams.get('zalo_error'), linked: u.searchParams.has('zalo_linked') };
  if (out.ticket || out.error || out.linked) {
    for (const k of ['zalo_ticket', 'zalo_error', 'zalo_linked']) u.searchParams.delete(k);
    history.replaceState(history.state, '', u.toString());
  }
  return out;
}

/** Máy chủ có bật đăng nhập Zalo cho app bán hàng không. */
export async function zaloEnabled(server: string): Promise<boolean> {
  try {
    const r = await fetch(`${server.replace(/\/+$/, '')}/auth/zalo/apps`, { signal: AbortSignal.timeout(5_000) });
    return r.ok && ((await r.json()) as { pos?: boolean }).pos === true;
  } catch {
    return false;
  }
}
