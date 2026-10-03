import { backendPublic } from '@/lib/backend-raw';

/** Trạng thái một lần gọi món (điện thoại khách hỏi định kỳ). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const res = await backendPublic(`/public/order/${encodeURIComponent(token)}/requests/${encodeURIComponent(id)}`);
  return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
