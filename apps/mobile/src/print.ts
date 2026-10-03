/**
 * In hoá đơn trên điện thoại / máy POS Android: dựng cùng mẫu HTML với desktop (shared/receipt.ts)
 * trong iframe ẩn rồi gọi lệnh in của trình duyệt — Android chọn máy in (dịch vụ in của máy POS Sunmi / máy in
 * Wi-Fi / Bluetooth qua app dịch vụ in) hoặc "Lưu PDF". In thẳng không hỏi (ESC/POS Bluetooth) để bản APK (M4).
 */
import QRCode from 'qrcode';
import { buildVietQr } from '@pos/shared-types';
import type { OrderDetail, ShopSettings } from '@shared/ipc';
import { receiptHtml, type PaperWidth, type ReceiptOptions } from '@shared/receipt';

const PAPER_KEY = 'pos.paperWidth';

export function getPaperWidth(): PaperWidth {
  try {
    return localStorage.getItem(PAPER_KEY) === '80' ? 80 : 58;
  } catch {
    return 58;
  }
}

export function setPaperWidth(w: PaperWidth): void {
  try {
    localStorage.setItem(PAPER_KEY, String(w));
  } catch {
    /* chế độ riêng tư — dùng mặc định */
  }
}

export async function printReceipt(detail: OrderDetail, shop: ShopSettings, opts: Omit<ReceiptOptions, 'paperWidth' | 'qrDataUrl'> = {}): Promise<void> {
  let qrDataUrl: string | undefined;
  // Bill chưa thanh toán: in kèm mã VietQR để khách quét ngay trên giấy (giống desktop)
  if (detail.order.status === 'pending_payment' && shop.bankBin && shop.bankAccountNo) {
    try {
      const payload = buildVietQr({ bankBin: shop.bankBin, accountNo: shop.bankAccountNo, amount: detail.order.total - detail.order.paidAmount, description: detail.order.code });
      qrDataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
    } catch {
      /* thiếu thông tin ngân hàng — in không có QR */
    }
  }
  const html = receiptHtml(detail, shop, { ...opts, paperWidth: getPaperWidth(), qrDataUrl });
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    frame.srcdoc = html;
  });
  // Đợi ảnh (logo / QR) tải xong rồi mới in
  await Promise.all([...frame.contentDocument!.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))));
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 60_000);
}
