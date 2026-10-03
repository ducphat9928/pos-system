import 'server-only';

const BACKEND_URL = process.env['BACKEND_URL'] ?? 'http://localhost:4000';

/** Gọi backend lấy nguyên Response (ảnh, file) — dùng trong route handler, khác backend() chỉ trả JSON. */
export async function backendRaw(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(BACKEND_URL + path, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, cache: 'no-store' });
  } catch {
    return Response.json({ error: 'Không kết nối được máy chủ backend' }, { status: 503 });
  }
}

/** Gọi API công khai của backend (trang gọi món QR) — không kèm token, giữ nguyên mã lỗi để trình duyệt hiển thị. */
export async function backendPublic(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(BACKEND_URL + path, { ...init, cache: 'no-store' });
  } catch {
    return Response.json({ error: 'Không kết nối được máy chủ — thử lại sau ít phút' }, { status: 503 });
  }
}
