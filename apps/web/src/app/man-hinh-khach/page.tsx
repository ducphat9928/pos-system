import type { Metadata, Viewport } from 'next';
import { DisplayScreen } from './DisplayScreen';

export const metadata: Metadata = { title: 'Màn hình khách' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#2563eb' };

/**
 * Hộp QR / màn hình khách trên máy tính bảng hoặc điện thoại cũ đặt ở quầy: ghép với máy bán hàng bằng mã 6 số,
 * hiện món đang mua, mã VietQR đúng số tiền, đọc "Đã nhận … đồng". Trang công khai — chỉ cần mã ghép.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const backendUrl = (process.env['PUBLIC_BACKEND_URL'] || process.env['BACKEND_URL'] || 'http://localhost:4000').replace(/\/+$/, '');
  return <DisplayScreen backendUrl={backendUrl} initialCode={/^\d{6}$/.test(code ?? '') ? code! : ''} />;
}
