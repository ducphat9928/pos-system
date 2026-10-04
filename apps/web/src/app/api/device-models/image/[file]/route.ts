import { getToken } from '@/lib/backend';
import { backendRaw } from '@/lib/backend-raw';

/** Ảnh mặt hàng (cần đăng nhập Admin / kỹ thuật viên). Tên file ngẫu nhiên, đổi ảnh là đổi tên → cache lâu được. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const token = await getToken();
  if (!token) return new Response('Chưa đăng nhập', { status: 401 });
  const { file } = await params;
  const res = await backendRaw(`/admin/device-models/image/${encodeURIComponent(file)}`, token);
  if (!res.ok) return new Response('Không tìm thấy ảnh', { status: res.status });
  return new Response(res.body, {
    headers: { 'content-type': res.headers.get('content-type') ?? 'image/webp', 'cache-control': 'private, max-age=604800, immutable' },
  });
}
