import { getToken } from '@/lib/backend';
import { backendRaw } from '@/lib/backend-raw';

/** Tải ảnh mặt hàng (thiết bị / vật tư) lên: trình duyệt gửi ảnh đã thu nhỏ → chuyển tiếp backend kèm token trong cookie. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await getToken();
  if (!token) return Response.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const { id } = await params;
  const res = await backendRaw(`/admin/device-models/${encodeURIComponent(id)}/image`, token, {
    method: 'POST',
    headers: { 'content-type': req.headers.get('content-type') ?? 'application/octet-stream' },
    body: await req.arrayBuffer(),
  });
  return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } });
}
