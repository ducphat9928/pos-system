import type { LabelSize } from './ipc';
import { escapeHtml } from './receipt';

/**
 * Tem dán ly / món (cafe, trà sữa): mỗi LY một tem — số đơn to, bàn / mang đi, tên món, ghi chú, "Ly 2/5".
 * In bằng máy in tem (cùng máy với tem mã vạch, khổ riêng), mỗi tem một trang đúng khổ.
 */

export interface CupLabelSettings {
  /** Bật tem dán ly trên máy này. */
  enabled: boolean;
  /** Tự in khi thanh toán đơn ở quầy (đơn bán nhanh, không qua bàn). */
  onCheckout: boolean;
  /** Tự in các món vừa gửi bếp ở sơ đồ bàn. */
  onKitchen: boolean;
  size: LabelSize;
  showPrice: boolean;
  showShopName: boolean;
}

export interface CupLabelLine {
  name: string;
  qty: number;
  note: string | null;
  unitPrice: number;
}

export interface CupLabelJob {
  orderCode: string;
  /** Tên bàn; null = mang đi / bán ở quầy. */
  tableName: string | null;
  lines: CupLabelLine[];
  shopName?: string | null;
  at?: Date;
}

/** Tối đa số tem mỗi lần in (đơn đông vẫn đủ, chặn lỡ tay nhập số lượng 1000). */
export const MAX_CUP_LABELS = 200;

const pad = (n: number) => String(n).padStart(2, '0');
const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n);

/** Số thứ tự trong ngày của đơn: 4 số cuối mã HD (HD + yyMMdd + số máy + STT 4 số). */
export const orderNumber = (code: string) => (/^HD\d{12}$/.test(code) ? code.slice(-4) : code);

/** Tổng số tem (= tổng số ly) của một lần in. */
export const cupLabelCount = (lines: CupLabelLine[]) => lines.reduce((s, l) => s + Math.max(0, Math.floor(l.qty)), 0);

export function cupLabelsHtml(job: CupLabelJob, s: Pick<CupLabelSettings, 'showPrice' | 'showShopName'>, size: { width: number; height: number }): string {
  const e = escapeHtml;
  const total = cupLabelCount(job.lines);
  if (total === 0) throw new Error('Đơn không có món để in tem');
  if (total > MAX_CUP_LABELS) throw new Error(`In tối đa ${MAX_CUP_LABELS} tem mỗi lần`);
  const small = size.height < 25;
  const at = job.at ?? new Date();
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const where = job.tableName ? e(job.tableName) : 'Mang đi';
  const pages: string[] = [];
  let n = 0;
  for (const l of job.lines) {
    for (let i = 0; i < Math.floor(l.qty); i++) {
      n++;
      pages.push(`<section class="cup">
        <div class="top"><b class="no">#${e(orderNumber(job.orderCode))}</b><span class="where">${where}</span><span class="idx">${n}/${total}</span></div>
        <div class="name">${e(l.name)}</div>
        ${l.note ? `<div class="note">${e(l.note)}</div>` : ''}
        <div class="bottom"><span>${s.showShopName && job.shopName && !small ? e(job.shopName) : time}</span>${s.showPrice ? `<b>${vnd(l.unitPrice)}đ</b>` : `<span>${time}</span>`}</div>
      </section>`);
    }
  }
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>tem-ly-${e(job.orderCode)}</title><style>
  @page { size: ${size.width}mm ${size.height}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: Arial, Tahoma, sans-serif; color: #000; }
  .cup { width: ${size.width}mm; height: ${size.height}mm; padding: 1.2mm 1.6mm; display: flex; flex-direction: column; gap: 0.6mm;
         overflow: hidden; page-break-after: always; }
  .cup:last-child { page-break-after: auto; }
  .top { display: flex; align-items: baseline; gap: 1.5mm; border-bottom: 0.3mm solid #000; padding-bottom: 0.5mm; }
  .no { font-size: ${small ? 9 : 12}pt; line-height: 1; }
  .where { flex: 1; font-size: ${small ? 6 : 7}pt; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .idx { font-size: ${small ? 6 : 7}pt; }
  .name { font-size: ${small ? 7.5 : 9.5}pt; font-weight: 700; line-height: 1.15; max-height: 2.35em; overflow: hidden; }
  .note { font-size: ${small ? 6 : 7}pt; line-height: 1.2; max-height: 2.5em; overflow: hidden; font-style: italic; }
  .bottom { margin-top: auto; display: flex; justify-content: space-between; gap: 1mm; font-size: ${small ? 6 : 6.5}pt; white-space: nowrap; overflow: hidden; }
  .bottom b { font-size: ${small ? 7 : 8}pt; }
</style></head><body>${pages.join('')}</body></html>`;
}
