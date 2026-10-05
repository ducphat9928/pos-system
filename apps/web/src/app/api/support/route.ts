import { getSupport } from '@/lib/support';

/** Hồ sơ nhà cung cấp cho component phía trình duyệt (trang lỗi) — cùng nguồn với landing / cổng chủ shop. */
export async function GET() {
  return Response.json(await getSupport(), { headers: { 'cache-control': 'public, max-age=30' } });
}
