import { BrowserWindow } from 'electron';
import QRCode from 'qrcode';
import type { ID } from '@pos/shared-types';
import { QR_EVENT_CHANNEL, type QrAcceptResult, type QrFeedState, type QrRequest, type TableQr } from '@shared/ipc';
import { escapeHtml } from '@shared/receipt';
import { kitchenPrinting, sendToKitchen } from './kitchen';
import { assertCanSell, getLicenseState, posRequest, requireFeature } from './license';
import { getPrinterSettings, printHtml } from './printing';
import { isRealtimeReady, onPosEvent } from './realtime';
import { getProduct } from './repos/products';
import { getSettings } from './repos/settings';
import { addTableItems, getTable, hasOpenOrder } from './repos/tables';

/**
 * Gọi món QR tại bàn (bước I1+) phía máy POS:
 * - mã QR của bàn lấy từ máy chủ (token ngẫu nhiên), in ra máy in hoá đơn để dán bàn;
 * - yêu cầu gọi món: máy chủ đánh thức qua WebSocket ('qr'), hỏi định kỳ làm dự phòng;
 * - Nhận: máy chủ cho đúng một máy nhận → món vào đơn của bàn (+ gửi bếp nếu bật máy in bếp).
 */

const POLL_MS = 10_000;
/** Có WebSocket thì máy chủ báo ngay khi có yêu cầu → chỉ hỏi thưa làm dự phòng. */
const POLL_RT_MS = 45_000;

const state: QrFeedState = { allowed: null, requests: [], lastError: null };
let timer: NodeJS.Timeout | null = null;
let running = false;

function enabled(): boolean {
  const lic = getLicenseState();
  return lic.status === 'active' && lic.claims.features.qrOrder && lic.claims.features.tableMap;
}

function broadcast(): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(QR_EVENT_CHANNEL, getQrState());
}

export function getQrState(): QrFeedState {
  return { ...state, requests: [...state.requests] };
}

async function refresh(): Promise<void> {
  if (running) return;
  if (!enabled()) {
    if (state.requests.length || state.allowed !== null) Object.assign(state, { allowed: null, requests: [], lastError: null });
    return;
  }
  running = true;
  try {
    const res = await posRequest<{ allowed: boolean; requests: QrRequest[] }>('GET', '/pos/qr-requests');
    const changed = JSON.stringify(res.requests.map((r) => r.id)) !== JSON.stringify(state.requests.map((r) => r.id)) || res.allowed !== state.allowed;
    Object.assign(state, { allowed: res.allowed, requests: res.requests, lastError: null });
    if (changed) broadcast();
  } catch (err) {
    state.lastError = (err as Error).message;
  } finally {
    running = false;
  }
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void refresh().finally(() => schedule(isRealtimeReady() ? POLL_RT_MS : POLL_MS)), ms);
}

export function startQrFeed(): void {
  onPosEvent('qr', () => schedule(0));
  onPosEvent('ready', () => schedule(0)); // nối lại WebSocket → lấy bù yêu cầu lỡ
  schedule(5_000);
}

export async function refreshQr(): Promise<QrFeedState> {
  await refresh();
  return getQrState();
}

// ---------- Mã QR của bàn ----------

export async function getTableQr(tableId: ID, regenerate = false): Promise<TableQr> {
  requireFeature('qrOrder', 'Gói hiện tại không có gọi món QR tại bàn');
  const table = getTable(tableId);
  if (!table) throw new Error('Không tìm thấy bàn');
  const res = await posRequest<{ token: string; url: string | null }>(
    'POST',
    '/pos/qr-tables',
    { tableId, tableName: table.name, regenerate },
    'Cần mạng để lấy mã QR của bàn',
  );
  if (!res.url) throw new Error('Máy chủ chưa cài địa chỉ web (PUBLIC_WEB_URL) — liên hệ nhà cung cấp');
  const dataUrl = await QRCode.toDataURL(res.url, { errorCorrectionLevel: 'M', margin: 1, width: 480 });
  return { tableId, tableName: table.name, url: res.url, dataUrl };
}

/** In mã QR các bàn ra máy in hoá đơn: mỗi bàn một thẻ, cắt theo đường gạch. */
export async function printTableQrs(tableIds: ID[]): Promise<number> {
  if (!Array.isArray(tableIds) || tableIds.length === 0) throw new Error('Chưa chọn bàn');
  if (tableIds.length > 100) throw new Error('In tối đa 100 mã một lần');
  const qrs: TableQr[] = [];
  for (const id of tableIds) qrs.push(await getTableQr(id));
  const printer = getPrinterSettings();
  const shop = getSettings();
  const width = printer.paperWidth === 58 ? 48 : 72;
  const e = escapeHtml;
  const cards = qrs
    .map(
      (q) => `<div class="card">
  ${shop.shopName ? `<div class="shop">${e(shop.shopName)}</div>` : ''}
  <div class="table">${e(q.tableName)}</div>
  <img src="${q.dataUrl}" alt="">
  <div class="hint">Quét mã để xem thực đơn &amp; gọi món</div>
  <div class="small">Mở camera điện thoại · không cần cài ứng dụng</div>
</div>`,
    )
    .join('<div class="cut"></div>');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>qr-ban</title><style>
  @page { margin: 0; } * { box-sizing: border-box; }
  body { margin: 0; padding: 2mm 0 6mm; width: ${width}mm; font-family: Arial, Tahoma, sans-serif; color: #000; text-align: center; }
  .card { padding: 4mm 0; }
  .shop { font-size: 14px; font-weight: 700; text-transform: uppercase; }
  .table { margin: 2mm 0; font-size: ${printer.paperWidth === 58 ? 22 : 28}px; font-weight: 700; }
  img { display: block; width: ${printer.paperWidth === 58 ? 40 : 52}mm; height: auto; margin: 0 auto; image-rendering: pixelated; }
  .hint { margin-top: 2mm; font-size: 14px; font-weight: 700; }
  .small { font-size: 11px; }
  .cut { border-top: 1px dashed #000; margin: 2mm 0; }
</style></head><body>${cards}</body></html>`;
  await printHtml(html, { printerName: printer.printerName, copies: 1, page: { roll: printer.paperWidth } });
  return qrs.length;
}

// ---------- Nhận / từ chối ----------

export async function acceptQr(id: number): Promise<QrAcceptResult> {
  requireFeature('qrOrder', 'Gói hiện tại không có gọi món QR tại bàn');
  const req = state.requests.find((r) => r.id === id);
  if (!req) throw new Error('Yêu cầu không còn chờ (máy khác đã xử lý?)');
  // Kiểm trước ở máy này rồi mới nhận trên máy chủ — tránh khách thấy "đã nhận" mà món không vào đơn
  const table = getTable(req.tableId);
  if (!table) throw new Error(`Máy này chưa có "${req.tableName}" — bấm Đồng bộ ngay ở Cài đặt rồi thử lại`);
  if (!hasOpenOrder(table.id)) assertCanSell();
  const usable = req.items.filter((i) => getProduct(i.productId)?.isActive);
  if (usable.length === 0) throw new Error('Các món này chưa có trên máy (chưa đồng bộ về hoặc đã ngừng bán)');

  let accepted: QrRequest;
  try {
    accepted = await posRequest<QrRequest>('POST', `/pos/qr-requests/${id}/accept`, {}, 'Cần mạng để nhận yêu cầu gọi món');
  } finally {
    void refresh().then(broadcast);
  }
  const items = accepted.items.filter((i) => getProduct(i.productId)?.isActive);
  const skipped = accepted.items.filter((i) => !items.includes(i)).map((i) => i.name);
  const detail = addTableItems(table.id, items.map((i) => ({ productId: i.productId, qty: i.qty, note: i.note })));
  let kitchen = null;
  // Bật máy in bếp → in phiếu luôn; chưa bật thì để món ở "chưa gửi" cho nhân viên tự gửi
  if (kitchenPrinting()) {
    try {
      kitchen = await sendToKitchen(detail.order.id, 'Gọi món QR');
    } catch (err) {
      console.warn('[qr] không in được phiếu bếp', (err as Error).message);
    }
  }
  state.requests = state.requests.filter((r) => r.id !== id);
  broadcast();
  return { detail, skipped, kitchen };
}

export async function rejectQr(id: number, reason: string | null = null): Promise<void> {
  try {
    await posRequest('POST', `/pos/qr-requests/${id}/reject`, { reason: reason?.trim() || undefined }, 'Cần mạng để từ chối yêu cầu');
  } finally {
    state.requests = state.requests.filter((r) => r.id !== id);
    broadcast();
    void refresh();
  }
}
