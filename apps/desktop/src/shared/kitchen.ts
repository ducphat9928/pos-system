import { escapeHtml, type PaperWidth } from './receipt';

/**
 * Phiếu bếp / bar (bước I1) — HTML in qua driver Windows như hoá đơn.
 * Chữ to, chỉ tên món + số lượng + ghi chú: bếp đọc nhanh, không cần giá.
 */

export interface KitchenLine {
  name: string;
  qty: number;
  /** Tuỳ chọn món (size, topping…) — luôn in. */
  options?: string | null;
  /** Ghi chú khách dặn — cửa hàng có thể tắt in (KitchenPrinterSettings.printNotes). */
  note: string | null;
}

export interface KitchenTicket {
  kind: 'order' | 'cancel';
  tableName: string | null;
  orderCode: string;
  staffName?: string | null;
  /** Nguồn gọi món, vd "QR tại bàn". */
  source?: string | null;
  lines: KitchenLine[];
  at?: Date;
}

const PRINTABLE_MM: Record<PaperWidth, number> = { 80: 72, 58: 48 };
const pad = (n: number) => String(n).padStart(2, '0');

const noteOf = (l: KitchenLine) => [l.options, l.note?.trim()].filter(Boolean).join(' · ') || null;

export function kitchenTicketHtml(t: KitchenTicket, paperWidth: PaperWidth): string {
  const e = escapeHtml;
  const small = paperWidth === 58;
  const at = t.at ?? new Date();
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())} ${pad(at.getDate())}/${pad(at.getMonth() + 1)}`;
  const rows = t.lines
    .map(
      (l) => `<tr><td class="qty">${l.qty}</td><td class="name">${e(l.name)}${noteOf(l) ? `<div class="note">* ${e(noteOf(l)!)}</div>` : ''}</td></tr>`,
    )
    .join('');
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>${t.kind === 'cancel' ? 'huy' : 'bep'}-${e(t.orderCode)}</title>
<style>
  @page { margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2mm 0 6mm; width: ${PRINTABLE_MM[paperWidth]}mm; font-family: Arial, Tahoma, sans-serif;
         font-size: ${small ? 13 : 15}px; line-height: 1.3; color: #000; }
  .c { text-align: center; }
  .title { font-size: ${small ? 16 : 19}px; font-weight: 700; }
  .cancel { border: 2px solid #000; padding: 2px; }
  .table { font-size: ${small ? 22 : 28}px; font-weight: 700; margin: 2px 0; }
  .meta { font-size: 0.85em; }
  hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 3px 0; vertical-align: top; }
  .qty { width: 2.6em; font-size: 1.35em; font-weight: 700; }
  .name { font-size: 1.15em; font-weight: 700; }
  .note { font-size: 0.85em; font-weight: 400; font-style: italic; }
</style></head>
<body>
  <div class="c">
    <div class="title${t.kind === 'cancel' ? ' cancel' : ''}">${t.kind === 'cancel' ? 'HUỶ MÓN' : 'PHIẾU BẾP'}</div>
    ${t.tableName ? `<div class="table">${e(t.tableName)}</div>` : ''}
    <div class="meta">${e(t.orderCode)} · ${time}${t.staffName ? ` · ${e(t.staffName)}` : ''}</div>
    ${t.source ? `<div class="meta">${e(t.source)}</div>` : ''}
  </div>
  <hr>
  <table>${rows}</table>
  <hr>
  <div class="c meta">${t.lines.reduce((n, l) => n + l.qty, 0)} món</div>
</body></html>`;
}
