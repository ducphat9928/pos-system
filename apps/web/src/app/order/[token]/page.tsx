import type { Metadata, Viewport } from 'next';
import { cache } from 'react';
import { QrCode } from 'lucide-react';
import { backend, BackendError } from '@/lib/backend';
import { OrderApp, type Menu } from './OrderApp';
import './order.css';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#2563eb' };

type Props = { params: Promise<{ token: string }> };

/** cache: metadata và trang dùng chung một lần gọi backend. */
const loadMenu = cache(async (token: string): Promise<Menu | { error: string }> => {
  try {
    return await backend<Menu>(`/public/order/${encodeURIComponent(token)}`, { auth: false });
  } catch (err) {
    if (err instanceof BackendError) return { error: err.message };
    throw err;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const menu = await loadMenu((await params).token);
  return { title: { absolute: 'error' in menu ? 'Gọi món' : `${menu.table.name} · ${menu.shop.name}` } };
}

/** Trang khách quét QR tại bàn để gọi món (công khai, không đăng nhập). */
export default async function OrderPage({ params }: Props) {
  const { token } = await params;
  const menu = await loadMenu(token);
  if ('error' in menu) {
    return (
      <div className="qo qo--center">
        <QrCode size={40} />
        <h1>Không mở được thực đơn</h1>
        <p>{menu.error}</p>
      </div>
    );
  }
  return <OrderApp token={token} menu={menu} />;
}
