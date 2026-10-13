import { BrowserWindow } from 'electron';
import { BANK_EVENT_CHANNEL, type BankEventNotice, type BankEventResult, type BankFeedStatus, type OrderDetail } from '@shared/ipc';
import { getDb } from './db/database';
import { getLicenseState, posRequest } from './license';
import { isRealtimeReady } from './realtime';
import { countPendingOrders, getOrder, payDraftByTransfer, receiveTransfer } from './repos/orders';

/**
 * Tiền vào tài khoản bán hàng của shop (webhook ngân hàng → backend → đây).
 * Hỏi máy chủ theo con trỏ: có đơn chờ chuyển khoản thì 3 giây/lần, không thì 5 giây.
 * Khớp mã HD… của đơn đang chờ và đủ tiền → tự xác nhận; mọi khoản tiền vào đều báo xuống renderer để đọc loa.
 */

const CURSOR_KEY = 'bank_events_cursor';
const FAST_MS = 3_000;
const IDLE_MS = 5_000; // loa đọc cả tiền vào không kèm đơn → không để quá lâu (sau này thay bằng WebSocket)
const NOT_CONFIGURED_MS = 5 * 60_000;
const ERROR_MS = 30_000;
/** Giao dịch cũ hơn mức này (lấy bù khi app vừa mở) thì không đọc loa. */
const FRESH_MS = 10 * 60_000;

interface ServerEvent {
  id: number;
  amount: number;
  description: string;
  orderCode: string | null;
  transactedAt: string;
}

/** Có WebSocket thì máy chủ tự đánh thức khi tiền về → chỉ hỏi định kỳ thưa làm dự phòng. */
const FAST_RT_MS = 15_000;
const IDLE_RT_MS = 60_000;

const status: Omit<BankFeedStatus, 'realtime'> = { configured: null, lastOkAt: null, lastError: null, allowed: null };
let timer: NodeJS.Timeout | null = null;
let running = false;

function getCursor(): number {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(CURSOR_KEY) as { value: string } | undefined;
  return Number(row?.value ?? 0) || 0;
}

function setCursor(id: number): void {
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(CURSOR_KEY, String(id));
}

/** Xử lý một giao dịch: tìm đơn theo mã, đủ tiền thì xác nhận. Không bao giờ ném lỗi ra ngoài. */
function handle(e: ServerEvent): BankEventNotice {
  let result: BankEventResult = 'no_order';
  let order: OrderDetail | null = null;
  if (e.orderCode) {
    const rows = getDb()
      .prepare('SELECT id, status, total FROM orders WHERE code = ? AND deleted_at IS NULL ORDER BY created_at DESC')
      .all(e.orderCode) as { id: string; status: string; total: number }[];
    const pending = rows.find((r) => r.status === 'pending_payment');
    if (pending) {
      try {
        const r = receiveTransfer(pending.id, e.amount, `bank:${e.id}`);
        order = r.detail;
        result = r.complete ? 'confirmed' : 'short';
      } catch (err) {
        console.warn('[bank-feed] không ghi nhận được tiền vào đơn', e.orderCode, (err as Error).message);
        result = 'short';
        order = getOrder(pending.id);
      }
    } else {
      result = rows.length ? 'already_paid' : 'unknown_order';
      // Phiếu tạm tính tại bàn (in kèm QR) → chuyển đủ thì tự chốt đơn
      const draft = rows.find((r) => r.status === 'draft');
      if (draft) {
        try {
          const paid = payDraftByTransfer(draft.id, e.amount, `bank:${e.id}`);
          if (paid) {
            order = paid;
            result = 'confirmed';
          }
        } catch (err) {
          console.warn('[bank-feed] không chốt được phiếu tạm tính', e.orderCode, (err as Error).message);
        }
      }
    }
  }
  return {
    ...e,
    result,
    order,
    fresh: Date.now() - Date.parse(e.transactedAt) < FRESH_MS,
  };
}

function broadcast(notice: BankEventNotice): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(BANK_EVENT_CHANNEL, notice);
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  let delay = IDLE_MS;
  try {
    const lic = getLicenseState();
    if (lic.status !== 'active') return; // chưa kích hoạt → hỏi lại sau
    if (!lic.claims.features.bankWebhook) {
      // Gói không có webhook ngân hàng (vd Bình dân) → xác nhận đơn chuyển khoản bằng tay, không hỏi máy chủ.
      status.allowed = false;
      status.configured = false;
      delay = NOT_CONFIGURED_MS;
      return;
    }
    const res = await posRequest<{ configured: boolean; allowed?: boolean; events: ServerEvent[] }>('GET', `/pos/bank-events?after=${getCursor()}&limit=50`);
    status.configured = res.configured;
    status.allowed = res.allowed ?? true;
    status.lastOkAt = new Date().toISOString();
    status.lastError = null;
    for (const e of res.events) {
      broadcast(handle(e));
      setCursor(e.id); // từng giao dịch một: tắt app giữa chừng cũng không xử lý lại
    }
    if (!res.configured) delay = NOT_CONFIGURED_MS;
    else if (res.events.length === 50) delay = 0; // còn nữa
    else if (isRealtimeReady()) delay = countPendingOrders() > 0 ? FAST_RT_MS : IDLE_RT_MS;
    else delay = countPendingOrders() > 0 ? FAST_MS : IDLE_MS;
  } catch (err) {
    status.lastError = (err as Error).message;
    delay = ERROR_MS;
  } finally {
    running = false;
    schedule(delay);
  }
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void tick(), ms);
}

export function startBankFeed(): void {
  schedule(3_000);
}

export function getBankFeedStatus(): BankFeedStatus {
  return { ...status, realtime: isRealtimeReady() };
}

/** Hỏi ngay (vừa hiện QR, vừa kích hoạt…). */
export async function pokeBankFeed(): Promise<void> {
  schedule(0);
}
