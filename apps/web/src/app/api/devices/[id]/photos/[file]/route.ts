import { getToken } from '@/lib/backend';
import { backendRaw } from '@/lib/backend-raw';

/** Xem ảnh thiết bị (cần đăng nhập Admin / kỹ thuật viên). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const token = await getToken();
  if (!token) return new Response('Chưa đăng nhập', { status: 401 });
  const { id, file } = await params;
  const res = await backendRaw(`/admin/devices/${encodeURIComponent(id)}/photos/${encodeURIComponent(file)}`, token);
  if (!res.ok) return new Response('Không tìm thấy ảnh', { status: res.status });
  return new Response(res.body, {
    headers: { 'content-type': res.headers.get('content-type') ?? 'image/jpeg', 'cache-control': 'private, max-age=86400' },
  });
}
