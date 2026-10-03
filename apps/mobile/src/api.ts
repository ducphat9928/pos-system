/**
 * `pos` = cùng cách gọi như window.pos của desktop (pos.orders.checkout(...)), chạy qua Worker.
 * `posEvents` = sự kiện Worker phát (tiền vào, license đổi).
 */
import { BANK_EVENT_CHANNEL, LICENSE_CHANGED_CHANNEL, type BankEventNotice } from '@shared/ipc';
import { MOBILE_CHANNELS, type MobileApi, type WorkerMessage, type WorkerRequest } from './rpc';

const worker = new Worker(new URL('./worker/main.ts', import.meta.url), { type: 'module' });

let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const listeners = new Map<string, Set<(payload: unknown) => void>>();

let readyResolve!: () => void;
let readyReject!: (e: Error) => void;
/** Worker đã mở xong database (lỗi = trình duyệt không hỗ trợ / app mở ở tab khác). */
export const workerReady = new Promise<void>((res, rej) => {
  readyResolve = res;
  readyReject = rej;
});

worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
  const m = ev.data;
  if (m.type === 'ready') readyResolve();
  else if (m.type === 'fatal') readyReject(new Error(m.error));
  else if (m.type === 'event') listeners.get(m.channel)?.forEach((cb) => cb(m.payload));
  else {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.data);
    else p.reject(new Error(m.error));
  }
};
worker.onerror = (ev) => readyReject(new Error(ev.message || 'Không chạy được bộ xử lý dữ liệu'));

function call(group: string, fn: string, args: unknown[]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const req: WorkerRequest = { id, group, fn, args };
    worker.postMessage(req);
  });
}

const api: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {};
for (const [group, fns] of Object.entries(MOBILE_CHANNELS)) {
  api[group] = {};
  for (const fn of fns as string[]) api[group][fn] = (...args) => call(group, fn, args);
}

export const pos = api as unknown as MobileApi;

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const set = listeners.get(channel) ?? new Set();
  listeners.set(channel, set);
  const l = cb as (p: unknown) => void;
  set.add(l);
  return () => void set.delete(l);
}

export const posEvents = {
  onBankEvent: (cb: (n: BankEventNotice) => void) => on(BANK_EVENT_CHANNEL, cb),
  onLicenseChanged: (cb: () => void) => on(LICENSE_CHANGED_CHANNEL, cb),
};

// Component dùng lại từ desktop (form sản phẩm, nhập kho, chọn khách, trả hàng) gọi window.pos / window.posEvents
// như trong Electron — trỏ về Worker. Chỉ các nhóm có trong MOBILE_CHANNELS mới gọi được.
window.pos = pos as unknown as Window['pos'];
window.posEvents = { ...posEvents, onUpdateState: () => () => undefined, onQrRequests: () => () => undefined } as unknown as Window['posEvents'];
