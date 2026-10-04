/**
 * Đẩy trạng thái quầy tới màn hình khách (màn hình thứ 2) + hộp QR / máy tính bảng đã ghép (main/devices.ts).
 * Lỗi không bao giờ chặn bán hàng.
 */
import { DISPLAY_MAX_LINES, findBank, type DisplayState } from '@pos/shared-types';
import type { OrderDetail, ShopSettings } from '@shared/ipc';

function push(state: DisplayState): void {
  void window.pos.devices.push(state).catch(() => undefined);
}

export function displayIdle(shopName: string): void {
  push({ kind: 'idle', shopName });
}

export function displayCart(shopName: string, lines: { name: string; qty: number; total: number }[], discount: number, total: number): void {
  if (!lines.length) return displayIdle(shopName);
  push({
    kind: 'cart',
    shopName,
    lines: lines.slice(-DISPLAY_MAX_LINES),
    itemCount: lines.reduce((s, l) => s + l.qty, 0),
    discount,
    total,
  });
}

export function displayQr(detail: OrderDetail, shop: ShopSettings): void {
  push({
    kind: 'qr',
    shopName: shop.shopName,
    amount: detail.order.total - detail.order.paidAmount,
    orderCode: detail.order.code,
    bankBin: shop.bankBin,
    bankName: findBank(shop.bankBin)?.shortName ?? '',
    accountNo: shop.bankAccountNo,
    accountName: shop.bankAccountName,
  });
}

export function displayPaid(shopName: string, amount: number, method: 'cash' | 'vietqr' | 'card', change = 0): void {
  push({ kind: 'paid', shopName, amount, method, change });
}
