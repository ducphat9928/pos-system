/**
 * In hoá đơn trên điện thoại / máy POS Android, cùng mẫu HTML với desktop (shared/receipt.ts):
 * - Bản APK đã chọn máy in Bluetooth (Sunmi gắn sẵn / máy in rời): vẽ hoá đơn thành ảnh → ESC/POS → in thẳng (src/escpos.ts).
 * - Còn lại (trình duyệt, APK chưa chọn máy in): iframe ẩn + lệnh in của trình duyệt — Android chọn máy in
 *   (dịch vụ in của máy / máy in Wi-Fi) hoặc "Lưu PDF".
 */
import QRCode from 'qrcode';
import { buildVietQr } from '@pos/shared-types';
import type { OrderDetail, ShopSettings } from '@shared/ipc';
import { receiptHtml, testPageHtml, type PaperWidth, type ReceiptOptions } from '@shared/receipt';
import { receiptToEscPos, toBase64 } from './escpos';
import { BtPrinter, isNative, savedPrinter } from './native';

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

async function printHtml(html: string): Promise<void> {
  const printer = isNative ? savedPrinter() : null;
  if (printer) {
    const bytes = await receiptToEscPos(html, getPaperWidth());
    await BtPrinter.print({ address: printer.address, data: toBase64(bytes) });
    return;
  }
  const paper = getPaperWidth();
  // iframe rộng đúng khổ giấy (ẩn ngoài màn hình) để đo được chiều cao thật của hoá đơn
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${paper}mm;height:100px;border:0;opacity:0;`;
  document.body.appendChild(frame);
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    frame.srcdoc = html;
  });
  const doc = frame.contentDocument!;
  // Đợi ảnh (logo / QR) tải xong rồi mới in
  await Promise.all([...doc.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))));
  // Mẫu hoá đơn (chung với desktop) không ghi khổ giấy — desktop đặt khổ lúc gọi lệnh in. Trình duyệt mặc định A4
  // → hoá đơn nằm ở góc trang. Đặt trang đúng khổ cuộn × chiều cao hoá đơn: máy in nhiệt và "Lưu PDF" ra một tờ vừa khít.
  const heightMm = Math.ceil((doc.body.scrollHeight * 25.4) / 96) + 2;
  const page = doc.createElement('style');
  page.textContent = `@page { size: ${paper}mm ${heightMm}mm; margin: 0; }`;
  doc.head.appendChild(page);
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 60_000);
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
  await printHtml(receiptHtml(detail, shop, { ...opts, paperWidth: getPaperWidth(), qrDataUrl }));
}

/** Trang in thử: kiểm tra khổ giấy và tiếng Việt có dấu. */
export function printTestPage(shop: ShopSettings, printerName: string): Promise<void> {
  return printHtml(testPageHtml(shop, getPaperWidth(), printerName));
}
