import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow } from 'electron';
import QRCode from 'qrcode';
import type { ID } from '@pos/shared-types';
import type { PrinterInfo, PrinterSettings } from '@shared/ipc';
import { cleanReceiptShow, memberCardHtml, receiptHtml, voucherSlipsHtml, receiptQr, RECEIPT_SHOW_DEFAULTS, testPageHtml, type ReceiptOptions } from '@shared/receipt';
import { getDb } from './db/database';
import { assertCanPrint, currentShopType } from './license';
import { memberSummary } from './repos/loyalty';
import { getVoucher } from './repos/vouchers';
import { getOrder } from './repos/orders';
import { getSettings } from './repos/settings';

const KEY = 'printer_settings';
const DEFAULTS: PrinterSettings = { printerName: '', paperWidth: 80, autoPrint: false, copies: 1, receiptQr: 'unpaid', receiptShow: RECEIPT_SHOW_DEFAULTS };
const QR_MODES: PrinterSettings['receiptQr'][] = ['unpaid', 'always', 'off'];

/** Cài đặt máy in theo từng máy POS (bảng settings là local, không đồng bộ). */
export function getPrinterSettings(): PrinterSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  const saved = row ? (JSON.parse(row.value) as Partial<PrinterSettings>) : {};
  // Cài đặt cũ chưa có receiptShow / thiếu khoá mới → mặc định in
  return { ...DEFAULTS, ...saved, receiptShow: cleanReceiptShow(saved.receiptShow) };
}

export function updatePrinterSettings(input: PrinterSettings): PrinterSettings {
  if (input.paperWidth !== 80 && input.paperWidth !== 58) throw new Error('Khổ giấy không hợp lệ');
  if (!Number.isInteger(input.copies) || input.copies < 1 || input.copies > 5) throw new Error('Số liên in phải từ 1 đến 5');
  const s: PrinterSettings = {
    printerName: input.printerName.trim(),
    paperWidth: input.paperWidth,
    autoPrint: !!input.autoPrint,
    copies: input.copies,
    receiptQr: QR_MODES.includes(input.receiptQr) ? input.receiptQr : DEFAULTS.receiptQr,
    receiptShow: cleanReceiptShow(input.receiptShow),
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

/** Khổ trang khi in: cuộn giấy (bill — dài theo nội dung) hoặc cố định (tem nhãn, mỗi tem một trang). */
export type PageSpec = { roll: 80 | 58 } | { fixedMm: { width: number; height: number } };

/** Cửa sổ ẩn hiển thị HTML cần in. HTML là nội dung tĩnh, mọi dữ liệu người dùng đã escape; sandbox, không preload. */
async function renderWindow(html: string): Promise<BrowserWindow> {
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

/**
 * Khổ trang (micron). Cuộn giấy: bề rộng cuộn × chiều cao nội dung đo được (+ 8mm dư cho dao cắt) —
 * driver không đẩy giấy trắng tới hết trang A4 / 297mm. Tem: đúng khổ tem.
 */
async function pageSizeFor(win: BrowserWindow, page: PageSpec): Promise<{ width: number; height: number }> {
  if ('fixedMm' in page) return { width: page.fixedMm.width * 1000, height: page.fixedMm.height * 1000 };
  // Chiều cao thật của nội dung (documentElement luôn ≥ chiều cao cửa sổ ẩn)
  const px = Number(await win.webContents.executeJavaScript('Math.ceil(document.body.getBoundingClientRect().height)')) || 800;
  const mm = Math.ceil((px * 25.4) / 96) + 8;
  return { width: page.roll * 1000, height: Math.max(mm, 60) * 1000 };
}

/** Xuất ra PDF đúng khổ in (kiểm mẫu in khi chưa có máy in thật). */
export async function htmlToPdf(html: string, page: PageSpec): Promise<Buffer> {
  const win = await renderWindow(html);
  try {
    const size = await pageSizeFor(win, page);
    return await win.webContents.printToPDF({
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: size.width / 25400, height: size.height / 25400 },
    });
  } finally {
    win.destroy();
  }
}

/** In một tài liệu HTML qua driver Windows, không hiện hộp thoại. */
export async function printHtml(html: string, target: { printerName: string; copies: number; page: PageSpec }): Promise<void> {
  // Kiểm thử tự động: ghi PDF đúng khổ in thay vì gửi ra máy in
  const e2eDir = process.env['POS_E2E_PRINT_DIR'];
  if (e2eDir) {
    const name = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? 'in';
    const tag = 'roll' in target.page ? `${target.page.roll}mm` : `${target.page.fixedMm.width}x${target.page.fixedMm.height}`;
    writeFileSync(join(e2eDir, `${name}-${tag}.pdf`), await htmlToPdf(html, target.page));
    return;
  }
  if (target.printerName) {
    const printers = await listPrinters();
    if (!printers.some((p) => p.name === target.printerName)) {
      throw new Error(`Không tìm thấy máy in "${target.printerName}". Kiểm tra máy in đã bật và cắm cáp chưa.`);
    }
  }

  const win = await renderWindow(html);
  try {
    const pageSize = await pageSizeFor(win, target.page);
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          printBackground: true,
          deviceName: target.printerName || undefined,
          copies: target.copies,
          margins: { marginType: 'none' },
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
  // VietQR cuối hoá đơn (đơn còn phải thu: nội dung = mã đơn để webhook ngân hàng tự xác nhận)
  const payload = receiptQr(detail, shop, settings.receiptQr);
  const qrDataUrl = payload ? await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 360 }) : undefined;
  const { seatLabel, itemLabel } = currentShopType();
  await printHtml(receiptHtml(detail, shop, { ...opts, paperWidth: settings.paperWidth, qrDataUrl, show: settings.receiptShow, seatLabel, itemLabel }), {
    printerName: settings.printerName,
    copies: settings.copies,
    page: { roll: settings.paperWidth },
  });
}

export async function printTest(): Promise<void> {
  const settings = getPrinterSettings();
  await printHtml(testPageHtml(getSettings(), settings.paperWidth, settings.printerName || 'Máy in mặc định'), {
    printerName: settings.printerName,
    copies: 1,
    page: { roll: settings.paperWidth },
  });
}

/** In thẻ thành viên (QR = mã thẻ) ra máy in hoá đơn. */
export async function printMemberCard(customerId: ID): Promise<void> {
  const m = memberSummary(customerId);
  const settings = getPrinterSettings();
  const loyaltyOn = getSettings().loyalty.enabled;
  const qrDataUrl = await QRCode.toDataURL(m.memberCode, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
  const card = {
    shopName: getSettings().shopName,
    name: m.customer.name,
    phone: m.customer.phone,
    tier: loyaltyOn ? (m.tier?.name ?? null) : null,
    code: m.memberCode,
    points: loyaltyOn ? m.points : null,
    qrDataUrl,
  };
  await printHtml(memberCardHtml(card, settings.paperWidth), { printerName: settings.printerName, copies: 1, page: { roll: settings.paperWidth } });
}

/** In phiếu voucher (mã + QR để quét ở ô tìm sản phẩm) ra máy in hoá đơn. Trả về số phiếu đã in. */
export async function printVouchers(ids: ID[]): Promise<number> {
  const list = [...new Set(ids)].map((id) => getVoucher(id)).filter((v) => v !== null);
  if (!list.length) throw new Error('Chọn voucher cần in');
  if (list.length > 200) throw new Error('In tối đa 200 phiếu mỗi lần');
  const settings = getPrinterSettings();
  const slips = await Promise.all(
    list.map(async (voucher) => ({ voucher, qrDataUrl: await QRCode.toDataURL(voucher.code, { errorCorrectionLevel: 'M', margin: 1, width: 300 }) })),
  );
  await printHtml(voucherSlipsHtml(getSettings().shopName, slips, settings.paperWidth), { printerName: settings.printerName, copies: 1, page: { roll: settings.paperWidth } });
  return slips.length;
}
