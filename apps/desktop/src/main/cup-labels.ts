/**
 * Tem dán ly / món: in bằng máy in tem (labels.ts), cài đặt riêng theo từng máy POS (settings key 'cup_label').
 * - Tự in khi thanh toán ở quầy (onCheckout) và / hoặc khi gửi bếp ở sơ đồ bàn (onKitchen).
 * - In lại bằng tay cả đơn hoặc vài món.
 * Lỗi máy in tem khi TỰ in không làm hỏng thanh toán / gửi bếp — trả lỗi để màn hình báo.
 */
import { optionsWithNote, type ID } from '@pos/shared-types';
import { cupLabelsHtml, type CupLabelJob, type CupLabelSettings } from '@shared/cup-label';
import { getDb } from './db/database';
import { getLabelSettings, LABEL_SIZES } from './labels';
import { currentShopType } from './license';
import { printHtml } from './printing';
import { getOrder } from './repos/orders';
import { getSettings } from './repos/settings';

const KEY = 'cup_label';
const DEFAULTS: CupLabelSettings = { enabled: false, onCheckout: true, onKitchen: true, size: '40x30', showPrice: false, showShopName: true };

/** Cài đặt tem ly của máy này; loại hình không bán đồ uống (nail, bán lẻ…) thì luôn coi như tắt, dù máy từng bật. */
export function getCupLabelSettings(): CupLabelSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  const s = { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<CupLabelSettings>) : {}) };
  return currentShopType().cupLabels ? s : { ...s, enabled: false };
}

export function updateCupLabelSettings(input: CupLabelSettings): CupLabelSettings {
  if (!(input.size in LABEL_SIZES)) throw new Error('Khổ tem không hợp lệ');
  const s: CupLabelSettings = {
    enabled: !!input.enabled,
    onCheckout: !!input.onCheckout,
    onKitchen: !!input.onKitchen,
    size: input.size,
    showPrice: !!input.showPrice,
    showShopName: !!input.showShopName,
  };
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(s));
  return s;
}

/** Lệnh in tem cho một đơn; itemIds = chỉ các món này (vd món vừa gửi bếp). */
export function orderCupJob(orderId: ID, itemIds?: ID[]): CupLabelJob {
  const detail = getOrder(orderId);
  if (!detail) throw new Error('Không tìm thấy đơn');
  const pick = itemIds ? new Set(itemIds) : null;
  return {
    orderCode: detail.order.code,
    tableName: detail.tableName,
    shopName: getSettings().shopName,
    lines: detail.items.filter((i) => !pick || pick.has(i.id)).map((i) => ({ name: i.productName, qty: i.qty, note: optionsWithNote(i.options, i.note), unitPrice: i.unitPrice })),
  };
}

function html(job: CupLabelJob, s = getCupLabelSettings()): string {
  return cupLabelsHtml(job, s, LABEL_SIZES[s.size]);
}

async function print(job: CupLabelJob): Promise<number> {
  const s = getCupLabelSettings();
  await printHtml(html(job, s), { printerName: getLabelSettings().printerName, copies: 1, page: { fixedMm: LABEL_SIZES[s.size] } });
  return job.lines.reduce((n, l) => n + l.qty, 0);
}

/** In tem cả đơn (hoặc vài món) bằng tay — trả số tem đã gửi in. */
export function printOrderCupLabels(orderId: ID, itemIds?: ID[]): Promise<number> {
  return print(orderCupJob(orderId, itemIds));
}

export interface AutoCupResult {
  printed: number;
  /** Lỗi máy in tem — thanh toán / gửi bếp vẫn thành công. */
  error?: string;
}

/** Tự in sau thanh toán / gửi bếp nếu đã bật; null = không in (chưa bật / tắt chế độ này). */
export async function autoPrintCupLabels(when: 'checkout' | 'kitchen', orderId: ID, itemIds?: ID[]): Promise<AutoCupResult | null> {
  const s = getCupLabelSettings();
  if (!s.enabled || !(when === 'checkout' ? s.onCheckout : s.onKitchen)) return null;
  try {
    const job = orderCupJob(orderId, itemIds);
    if (!job.lines.length) return null;
    return { printed: await print(job) };
  } catch (e) {
    console.warn('[tem ly] không in được', (e as Error).message);
    return { printed: 0, error: (e as Error).message };
  }
}

const SAMPLE: CupLabelJob = {
  orderCode: 'HD261004010012',
  tableName: 'Bàn 5',
  lines: [
    { name: 'Trà sữa trân châu đường đen (L)', qty: 2, note: 'Ít đá, 50% đường, thêm thạch', unitPrice: 35000 },
    { name: 'Cà phê sữa đá', qty: 1, note: null, unitPrice: 25000 },
  ],
};

/** Xem trước tem mẫu theo cài đặt đang chỉnh (chưa lưu). */
export function previewCupLabels(s: CupLabelSettings): string {
  return html({ ...SAMPLE, shopName: getSettings().shopName }, s);
}

export async function printCupLabelTest(): Promise<void> {
  await print({ ...SAMPLE, shopName: getSettings().shopName, lines: SAMPLE.lines.slice(0, 1).map((l) => ({ ...l, qty: 1 })) });
}
