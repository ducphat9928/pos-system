/**
 * In tem mã vạch sản phẩm (bước Q) qua driver máy in tem (Xprinter XP-365B, Godex…), mỗi tem một trang đúng khổ.
 * - Mã vạch: EAN-13 nếu sản phẩm có mã vạch 13 số hợp lệ, còn lại Code 128 theo mã vạch / SKU (máy quét đọc được cả hai).
 * - Cài đặt máy in tem lưu theo máy (settings key 'label_settings'), tách khỏi máy in hoá đơn.
 */
import bwipjs from 'bwip-js/node';
import type { LabelItem, LabelSettings, LabelSize } from '@shared/ipc';
import { escapeHtml } from '@shared/receipt';
import { getDb } from './db/database';
import { printHtml } from './printing';
import { getProduct } from './repos/products';
import { getSettings } from './repos/settings';

const KEY = 'label_settings';
export const LABEL_SIZES: Record<LabelSize, { width: number; height: number }> = {
  '40x30': { width: 40, height: 30 },
  '50x30': { width: 50, height: 30 },
  '35x22': { width: 35, height: 22 },
};
const DEFAULTS: LabelSettings = { printerName: '', size: '40x30', showPrice: true, showShopName: true };
const MAX_LABELS = 500;

export function getLabelSettings(): LabelSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<LabelSettings>) : {}) };
}

export function updateLabelSettings(input: LabelSettings): LabelSettings {
  if (!(input.size in LABEL_SIZES)) throw new Error('Khổ tem không hợp lệ');
  const s: LabelSettings = { printerName: input.printerName.trim(), size: input.size, showPrice: !!input.showPrice, showShopName: !!input.showShopName };
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(s));
  return s;
}

/** EAN-13 hợp lệ (chữ số kiểm tra đúng). */
export function isEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const sum = [...code.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

/** SVG mã vạch (không kèm chữ — chữ in riêng để chỉnh cỡ theo tem). null nếu không mã hoá được. */
export function barcodeSvg(value: string): string | null {
  // Chữ có dấu / ký tự ngoài ASCII: máy quét đọc ra ký tự sai → không in mã vạch, chỉ in chữ
  if (!/^[\x20-\x7E]+$/.test(value)) return null;
  try {
    return bwipjs.toSVG({ bcid: isEan13(value) ? 'ean13' : 'code128', text: value, scale: 2, height: 10, includetext: false, paddingwidth: 0, paddingheight: 0 });
  } catch {
    return null;
  }
}

const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n);

/** HTML các tem: mỗi tem một trang khổ `size`. */
export function labelsHtml(items: LabelItem[], settings: LabelSettings): string {
  const { width, height } = LABEL_SIZES[settings.size];
  const small = height < 25;
  const shop = getSettings().shopName;
  let count = 0;
  const pages: string[] = [];
  for (const item of items) {
    const p = getProduct(item.productId);
    if (!p) throw new Error('Không tìm thấy sản phẩm');
    const copies = Math.floor(item.copies);
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_LABELS) throw new Error(`Số tem của "${p.name}" phải từ 1 đến ${MAX_LABELS}`);
    count += copies;
    if (count > MAX_LABELS) throw new Error(`In tối đa ${MAX_LABELS} tem mỗi lần`);
    const code = p.barcode || p.sku;
    const svg = barcodeSvg(code);
    const page = `<section class="label">
      ${settings.showShopName && shop && !small ? `<div class="shop">${escapeHtml(shop)}</div>` : ''}
      <div class="name">${escapeHtml(p.name)}</div>
      <div class="bc">${svg ?? ''}</div>
      <div class="code">${escapeHtml(code)}</div>
      ${settings.showPrice ? `<div class="price">${vnd(p.salePrice)}đ</div>` : ''}
    </section>`;
    for (let i = 0; i < copies; i++) pages.push(page);
  }
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>tem-${count}</title><style>
  @page { size: ${width}mm ${height}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: Arial, Tahoma, sans-serif; color: #000; }
  .label { width: ${width}mm; height: ${height}mm; padding: 1.2mm 1.5mm; display: flex; flex-direction: column; align-items: center;
           justify-content: space-between; overflow: hidden; page-break-after: always; text-align: center; }
  .label:last-child { page-break-after: auto; }
  .shop { font-size: 6pt; text-transform: uppercase; white-space: nowrap; overflow: hidden; max-width: 100%; }
  .name { font-size: ${small ? 6.5 : 7.5}pt; font-weight: 700; line-height: 1.15; max-height: 2.3em; overflow: hidden; }
  .bc { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; }
  .bc svg { width: 100%; height: 100%; max-height: ${small ? 7 : 10}mm; }
  .code { font-size: ${small ? 6 : 6.5}pt; letter-spacing: 0.5px; }
  .price { font-size: ${small ? 9 : 11}pt; font-weight: 700; line-height: 1.1; }
</style></head><body>${pages.join('')}</body></html>`;
}

export function previewLabels(items: LabelItem[]): string {
  return labelsHtml(items, getLabelSettings());
}

export async function printLabels(items: LabelItem[]): Promise<number> {
  if (!items.length) throw new Error('Chọn sản phẩm cần in tem');
  const settings = getLabelSettings();
  const html = labelsHtml(items, settings);
  await printHtml(html, { printerName: settings.printerName, copies: 1, page: { fixedMm: LABEL_SIZES[settings.size] } });
  return items.reduce((s, i) => s + Math.floor(i.copies), 0);
}
