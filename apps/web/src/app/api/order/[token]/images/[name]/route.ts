import { backendPublic } from '@/lib/backend-raw';

/** Ảnh món trên thực đơn QR — tên file là mã băm nội dung nên cache lâu dài. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; name: string }> }) {
  const { token, name } = await params;
  const res = await backendPublic(`/public/order/${encodeURIComponent(token)}/images/${encodeURIComponent(name)}`);
  if (!res.ok) return new Response('Không có ảnh', { status: res.status });
  return new Response(res.body, { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' } });
}
