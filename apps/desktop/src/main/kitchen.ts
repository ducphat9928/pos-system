import type { ID } from '@pos/shared-types';
import type { KitchenPrinterSettings, KitchenSendResult } from '@shared/ipc';
import { kitchenTicketHtml, type KitchenTicket } from '@shared/kitchen';
import { getDb } from './db/database';
import { getLicenseState } from './license';
import { printHtml } from './printing';
import { markSent, unsentLines } from './repos/tables';

/**
 * Phiếu bếp / bar (bước I1): máy in bếp cài trong Windows (USB hoặc LAN), cài đặt theo từng máy POS.
 * Gói không có kitchenPrint hoặc chưa bật máy in bếp → "Gửi bếp" chỉ đánh dấu đã gửi, không in.
 */

const KEY = 'kitchen_printer';
const DEFAULTS: KitchenPrinterSettings = { enabled: false, printerName: '', paperWidth: 80, copies: 1, printNotes: true };

export function getKitchenPrinter(): KitchenPrinterSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<KitchenPrinterSettings>) : {}) };
}

export function updateKitchenPrinter(input: KitchenPrinterSettings): KitchenPrinterSettings {
  if (input.paperWidth !== 80 && input.paperWidth !== 58) throw new Error('Khổ giấy không hợp lệ');
  if (!Number.isInteger(input.copies) || input.copies < 1 || input.copies > 3) throw new Error('Số liên phiếu bếp phải từ 1 đến 3');
  const s: KitchenPrinterSettings = {
    enabled: !!input.enabled,
    printerName: String(input.printerName ?? '').trim(),
    paperWidth: input.paperWidth,
    copies: input.copies,
    printNotes: input.printNotes !== false,
  };
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(s));
  return s;
}

/** Có in phiếu bếp không: gói có kitchenPrint + đã bật máy in bếp trên máy này. */
export function kitchenPrinting(): KitchenPrinterSettings | null {
  const lic = getLicenseState();
  const s = getKitchenPrinter();
  return lic.status === 'active' && lic.claims.features.kitchenPrint && s.enabled ? s : null;
}

/** In một phiếu bếp; trả false nếu không in (chưa bật). Lỗi máy in được ném ra. */
export async function printKitchenTicket(ticket: KitchenTicket): Promise<boolean> {
  const s = kitchenPrinting();
  if (!s || ticket.lines.length === 0) return false;
  // Cửa hàng tắt in ghi chú: bỏ ghi chú khách dặn, vẫn in tuỳ chọn món
  if (!s.printNotes) ticket = { ...ticket, lines: ticket.lines.map((l) => ({ ...l, note: null })) };
  await printHtml(kitchenTicketHtml(ticket, s.paperWidth), { printerName: s.printerName, copies: s.copies, page: { roll: s.paperWidth } });
  return true;
}

/** Gửi bếp các món chưa gửi: in phiếu rồi mới đánh dấu đã gửi (máy in lỗi → món vẫn ở trạng thái chưa gửi). */
export async function sendToKitchen(orderId: ID, source: string | null = null): Promise<KitchenSendResult> {
  const { ids, lines, code, tableName } = unsentLines(orderId);
  if (ids.length === 0) return { sent: 0, printed: false };
  const printed = await printKitchenTicket({ kind: 'order', tableName, orderCode: code, source, lines });
  markSent(ids);
  return { sent: ids.length, printed };
}

export async function printKitchenTest(): Promise<void> {
  const s = getKitchenPrinter();
  await printHtml(
    kitchenTicketHtml(
      { kind: 'order', tableName: 'Bàn thử', orderCode: 'IN THỬ', lines: [{ name: 'Cà phê sữa đá', qty: 2, note: s.printNotes ? 'Ít đường' : null }, { name: 'Trà đào', qty: 1, note: null }] },
      s.paperWidth,
    ),
    { printerName: s.printerName, copies: 1, page: { roll: s.paperWidth } },
  );
}
