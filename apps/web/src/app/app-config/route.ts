/** Cấu hình cho app bán hàng mobile (/app/): địa chỉ backend để điền sẵn ở màn đăng nhập — không cần build lại app khi đổi tên miền. */
export const dynamic = 'force-dynamic';

export function GET() {
  const backendUrl = (process.env['PUBLIC_BACKEND_URL'] || process.env['BACKEND_URL'] || 'http://localhost:4000').replace(/\/+$/, '');
  return Response.json({ backendUrl }, { headers: { 'cache-control': 'no-store' } });
}
