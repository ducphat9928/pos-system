import { backendPublic } from '@/lib/backend-raw';
import { clientIpHeader } from '@/lib/client-ip';

/** Khách gửi gọi món từ trang /order/<mã> (công khai) → backend tính giá, báo máy POS. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = await req.text();
  if (body.length > 20_000) return Response.json({ error: 'Yêu cầu quá lớn' }, { status: 413 });
  const res = await backendPublic(`/public/order/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(await clientIpHeader()) },
    body,
  });
  return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
