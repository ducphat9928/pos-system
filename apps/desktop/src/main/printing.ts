import { BrowserWindow } from 'electron';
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

/**
 * In một trang HTML qua driver Windows, không hiện hộp thoại.
 * Dùng cửa sổ ẩn, tắt JavaScript (HTML hoá đơn chỉ là nội dung tĩnh).
 */
async function printHtml(html: string, settings: PrinterSettings): Promise<void> {
  if (settings.printerName) {
    const printers = await listPrinters();
    if (!printers.some((p) => p.name === settings.printerName)) {
      throw new Error(`Không tìm thấy máy in "${settings.printerName}". Kiểm tra máy in đã bật và cắm cáp chưa.`);
    }
  }

  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 800,
    webPreferences: { sandbox: true, javascript: false, contextIsolation: true },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          printBackground: true,
          deviceName: settings.printerName || undefined,
          copies: settings.copies,
          margins: { marginType: 'none' },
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
  await printHtml(receiptHtml(detail, getSettings(), { ...opts, paperWidth: settings.paperWidth }), settings);
}

export async function printTest(): Promise<void> {
  const settings = getPrinterSettings();
  await printHtml(testPageHtml(getSettings(), settings.paperWidth, settings.printerName || 'Máy in mặc định'), {
    ...settings,
    copies: 1,
  });
}
