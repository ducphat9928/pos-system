import type { WorkerMessage } from '../rpc';

/** Gửi sự kiện (tiền vào, license đổi…) từ Worker về giao diện. */
export function postEvent(channel: string, payload?: unknown): void {
  const msg: WorkerMessage = { type: 'event', channel, payload };
  (self as unknown as { postMessage(m: unknown): void }).postMessage(msg);
}
