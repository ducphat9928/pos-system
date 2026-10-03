import { getToken } from '@/lib/backend';
import { backendRaw } from '@/lib/backend-raw';

/** Tải ảnh thiết bị lên: trình duyệt gửi file ảnh (đã thu nhỏ) → chuyển tiếp backend kèm token trong cookie. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await getToken();
  if (!token) return Response.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const { id } = await params;
  const caption = new URL(req.url).searchParams.get('caption') ?? '';
  const res = await backendRaw(`/admin/devices/${encodeURIComponent(id)}/photos?caption=${encodeURIComponent(caption)}`, token, {
    method: 'POST',
    headers: { 'content-type': req.headers.get('content-type') ?? 'application/octet-stream' },
    body: await req.arrayBuffer(),
  });
  return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } });
}
