import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow } from 'electron';
import QRCode from 'qrcode';
import { buildVietQr } from '@pos/shared-types';
import type { ID } from '@pos/shared-types';
import type { PrinterInfo, PrinterSettings } from '@shared/ipc';
import { receiptHtml, testPageHtml, type ReceiptOptions } from '@shared/receipt';
import { getDb } from './db/database';
import { assertCanPrint } from './license';
import { getOrder } from './repos/orders';
import { getSettings } from './repos/settings';

const KEY = 'printer_settings';
const DEFAULTS: PrinterSettings = { printerName: '', paperWidth: 80, autoPrint: false, copies: 1 };

/** Cài đặt máy in theo từng máy POS (bảng settings là local, không đồng bộ). */
export function getPrinterSettings(): PrinterSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<PrinterSettings>) : {}) };
}

export function updatePrinterSettings(input: PrinterSettings): PrinterSettings {
  if (input.paperWidth !== 80 && input.paperWidth !== 58) throw new Error('Khổ giấy không hợp lệ');
  if (!Number.isInteger(input.copies) || input.copies < 1 || input.copies > 5) throw new Error('Số liên in phải từ 1 đến 5');
  const s: PrinterSettings = {
    printerName: input.printerName.trim(),
    paperWidth: input.paperWidth,
    autoPrint: !!input.autoPrint,
    copies: input.copies,
  };
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(s));
  return s;
}

function anyWebContents() {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  if (!win) throw new Error('Chưa có cửa sổ ứng dụng');
  return win.webContents;
}

export async function listPrinters(): Promise<PrinterInfo[]> {
  const printers = await anyWebContents().getPrintersAsync();
  return printers.map((p) => ({ name: p.name, displayName: p.displayName || p.name }));
}

/** Cửa sổ ẩn hiển thị HTML hoá đơn. HTML là nội dung tĩnh, mọi dữ liệu người dùng đã escape (receipt.ts); sandbox, không preload. */
async function renderReceiptWindow(html: string): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 800,
    // Bật JavaScript chỉ để main đo chiều cao nội dung (executeJavaScript) — trang không chứa script nào
    webPreferences: { sandbox: true, javascript: true, contextIsolation: true },
  });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win;
}

/** Khổ trang (micron) = bề rộng cuộn giấy × chiều cao nội dung đo được (+ 8mm dư cho dao cắt). */
async function receiptPageSize(win: BrowserWindow, paperWidth: 80 | 58): Promise<{ width: number; height: number }> {
  // Chiều cao thật của nội dung (documentElement luôn ≥ chiều cao cửa sổ ẩn)
  const px = Number(await win.webContents.executeJavaScript('Math.ceil(document.body.getBoundingClientRect().height)')) || 800;
  const mm = Math.ceil((px * 25.4) / 96) + 8;
  return { width: paperWidth * 1000, height: Math.max(mm, 60) * 1000 };
}

/** Xuất hoá đơn ra PDF đúng khổ giấy in (kiểm thử mẫu in khi chưa có máy in nhiệt). */
export async function receiptPdf(html: string, paperWidth: 80 | 58): Promise<Buffer> {
  const win = await renderReceiptWindow(html);
  try {
    const size = await receiptPageSize(win, paperWidth);
    return await win.webContents.printToPDF({
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: size.width / 25400, height: size.height / 25400 },
    });
  } finally {
    win.destroy();
  }
}

/**
 * In một trang HTML qua driver Windows, không hiện hộp thoại.
 * Dùng cửa sổ ẩn, in đúng khổ cuộn giấy × chiều dài bill.
 */
async function printHtml(html: string, settings: PrinterSettings): Promise<void> {
  // Kiểm thử tự động: ghi PDF đúng khổ in thay vì gửi ra máy in
  const e2eDir = process.env['POS_E2E_PRINT_DIR'];
  if (e2eDir) {
    const name = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? 'in';
    writeFileSync(join(e2eDir, `${name}-${settings.paperWidth}mm.pdf`), await receiptPdf(html, settings.paperWidth));
    return;
  }
  if (settings.printerName) {
    const printers = await listPrinters();
    if (!printers.some((p) => p.name === settings.printerName)) {
      throw new Error(`Không tìm thấy máy in "${settings.printerName}". Kiểm tra máy in đã bật và cắm cáp chưa.`);
    }
  }

  const win = await renderReceiptWindow(html);
  try {
    const pageSize = await receiptPageSize(win, settings.paperWidth);
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          printBackground: true,
          deviceName: settings.printerName || undefined,
          copies: settings.copies,
          margins: { marginType: 'none' },
          // Trang đúng khổ cuộn giấy × chiều dài bill: driver không đẩy giấy trắng tới hết trang A4 / 297mm
          pageSize,
        },
        (success, failureReason) => (success ? resolve() : reject(new Error(`In thất bại: ${failureReason || 'không rõ lý do'}`))),
      );
    });
  } finally {
    win.destroy();
  }
}

export async function printOrder(orderId: ID, opts: Omit<ReceiptOptions, 'paperWidth'> = {}): Promise<void> {
  const detail = getOrder(orderId);
  if (!detail) throw new Error('Không tìm thấy đơn hàng');
  assertCanPrint(detail.order.createdAt);
  const settings = getPrinterSettings();
  const shop = getSettings();
  // Đơn chờ chuyển khoản: in kèm VietQR (nội dung = mã đơn để webhook ngân hàng tự xác nhận)
  let qrDataUrl: string | undefined;
  if (detail.order.status === 'pending_payment' && shop.bankBin && shop.bankAccountNo) {
    const payload = buildVietQr({
      bankBin: shop.bankBin,
      accountNo: shop.bankAccountNo,
      amount: detail.order.total - detail.order.paidAmount,
      description: detail.order.code,
    });
    qrDataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
  }
  await printHtml(receiptHtml(detail, shop, { ...opts, paperWidth: settings.paperWidth, qrDataUrl }), settings);
}

export async function printTest(): Promise<void> {
  const settings = getPrinterSettings();
  await printHtml(testPageHtml(getSettings(), settings.paperWidth, settings.printerName || 'Máy in mặc định'), {
    ...settings,
    copies: 1,
  });
}
