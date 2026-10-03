import { BrowserWindow } from 'electron';
import { LICENSE_CHANGED_CHANNEL } from '@shared/ipc';
import { pokeBankFeed } from './bank-feed';
import { posConnection, refreshLicense } from './license';
import { pokeSync } from './sync';

/**
 * Kết nối WebSocket tới backend (/pos/stream) để được đánh thức ngay khi:
 * - tiền vào tài khoản bán hàng → hỏi bank-feed liền (thay vì đợi lượt 3–5 giây);
 * - gói / hạn thay đổi, máy bị thu hồi → làm mới license ngay (gia hạn xong mở khoá tức thì).
 * Mất kết nối thì nối lại (2 giây → tối đa 60 giây); bank-feed vẫn tự hỏi định kỳ làm dự phòng.
 */

const MIN_RETRY_MS = 2_000;
const MAX_RETRY_MS = 60_000;

let ws: WebSocket | null = null;
let ready = false;
let retryMs = MIN_RETRY_MS;
let timer: NodeJS.Timeout | null = null;
let currentKey = '';

/** Module khác đăng ký nhận sự kiện (vd 'qr' — khách vừa gọi món) mà realtime không phải import chúng. */
const listeners = new Map<string, Set<() => void>>();
export function onPosEvent(type: string, cb: () => void): () => void {
  let set = listeners.get(type);
  if (!set) listeners.set(type, (set = new Set()));
  set.add(cb);
  return () => void set.delete(cb);
}
const emit = (type: string) => listeners.get(type)?.forEach((cb) => cb());

export function isRealtimeReady(): boolean {
  return ready;
}

function broadcastLicenseChanged(): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(LICENSE_CHANGED_CHANNEL);
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(connect, ms);
}

function connect(): void {
  const c = posConnection();
  if (!c) return schedule(15_000); // chưa kích hoạt
  currentKey = `${c.serverUrl}|${c.token}`;
  const url = `${c.serverUrl.replace(/^http/, 'ws').replace(/\/+$/, '')}/pos/stream`;
  let sock: WebSocket;
  try {
    sock = new WebSocket(url);
  } catch {
    return retry();
  }
  ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ type: 'auth', token: c.token, deviceId: c.deviceId }));
  sock.onmessage = (ev) => {
    let msg: { type?: string };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      ready = true;
      retryMs = MIN_RETRY_MS;
      void pokeBankFeed(); // bù phần lỡ trong lúc mất kết nối
      emit('ready');
    } else if (msg.type === 'bank') void pokeBankFeed();
    else if (msg.type === 'sync') pokeSync(); // máy khác của shop vừa đẩy dữ liệu
    else if (msg.type === 'qr') emit('qr'); // khách vừa gọi món qua QR tại bàn
    else if (msg.type === 'license') {
      void refreshLicense()
        .catch(() => undefined) // bị thu hồi → refreshLicense đã ghi trạng thái
        .finally(() => {
          broadcastLicenseChanged();
          pokeSync(); // vừa gia hạn → đẩy bù dữ liệu bị giữ lúc khoá
        });
    }
  };
  sock.onclose = (ev) => {
    ready = false;
    if (ws !== sock) return; // đã bị thay bằng kết nối mới
    ws = null;
    // 4401: license không hợp lệ / máy bị thu hồi → thử lại thưa hơn
    if (ev.code === 4401) retryMs = MAX_RETRY_MS;
    retry();
  };
  sock.onerror = () => undefined; // onclose sẽ xử lý
}

function retry(): void {
  schedule(retryMs);
  retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
}

export function startRealtime(): void {
  schedule(2_000);
  // License đổi (kích hoạt máy, đổi máy chủ, token mới) → kết nối lại với thông tin mới.
  setInterval(() => {
    const c = posConnection();
    const key = c ? `${c.serverUrl}|${c.token}` : '';
    if (key && key !== currentKey && ws) ws.close();
  }, 30_000);
}
