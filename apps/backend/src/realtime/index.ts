/**
 * Đẩy sự kiện xuống máy POS theo thời gian thực (WebSocket /pos/stream).
 *
 * Nguồn sự kiện: `notifyTenant(db, …)` (./notify.ts) gọi pg_notify TRONG transaction đang ghi dữ liệu →
 * Postgres chỉ phát khi transaction commit (không đẩy dữ liệu chưa ghi xong), và mọi tiến trình
 * backend đang LISTEN đều nhận → chạy được nhiều server sau load balancer.
 *
 * Giao thức: client mở kết nối, gửi {type:'auth', token, deviceId} trong 5 giây;
 * server trả {type:'ready'} rồi đẩy {type:'bank'} (tiền vào tài khoản bán hàng) /
 * {type:'license'} (gói, hạn, thu hồi máy thay đổi → làm mới license ngay).
 * Sai license → đóng mã 4401. Máy chỉ cần "đánh thức" — dữ liệu vẫn lấy qua API như cũ.
 * Màn hình khách / hộp QR (modules/display.ts) dùng chung đường này: gửi {type:'display-auth', token} →
 * nhận {type:'display', state} mỗi khi máy POS đã ghép cập nhật.
 */
import type { Server } from 'node:http';
import type { PoolClient } from 'pg';
import { WebSocketServer, type WebSocket } from 'ws';
import { pool } from '../db/pool.js';
import { authPos } from '../modules/pos.js';
import { verifyDisplayToken } from '../auth/jwt.js';
import { acceptDisplay, addDisplay, removeDisplay } from '../modules/display.js';
import type { DisplayClaims } from '../auth/jwt.js';
import { POS_EVENTS_CHANNEL as CHANNEL, type PosEventType } from './notify.js';

const AUTH_TIMEOUT_MS = 5_000;
const PING_MS = 30_000;

interface Conn {
  ws: WebSocket;
  tenantId: string;
  alive: boolean;
}

export interface Realtime {
  /** Số kết nối đang mở theo shop (để test / theo dõi). */
  connections(tenantId: string): number;
  close(): Promise<void>;
}

export function attachRealtime(server: Server): Realtime {
  const wss = new WebSocketServer({ server, path: '/pos/stream', maxPayload: 16 * 1024 });
  const byTenant = new Map<string, Set<Conn>>();
  let listener: PoolClient | null = null;
  let closed = false;

  const dispatch = (tenantId: string, type: PosEventType) => {
    for (const c of byTenant.get(tenantId) ?? []) if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify({ type }));
  };

  // Kết nối LISTEN riêng; mất kết nối DB thì nối lại sau 5 giây.
  const listen = async () => {
    if (closed) return;
    try {
      const client = await pool.connect();
      client.on('notification', (msg) => {
        try {
          const { tenantId, type } = JSON.parse(msg.payload ?? '{}') as { tenantId: string; type: PosEventType };
          dispatch(tenantId, type);
        } catch {
          /* payload lạ — bỏ qua */
        }
      });
      client.on('error', () => {
        client.release(true);
        listener = null;
        setTimeout(() => void listen(), 5_000);
      });
      await client.query(`LISTEN ${CHANNEL}`);
      listener = client;
    } catch (err) {
      console.warn('[realtime] không LISTEN được, thử lại sau 5 giây:', (err as Error).message);
      setTimeout(() => void listen(), 5_000);
    }
  };
  void listen();

  wss.on('connection', (ws, req) => {
    let conn: Conn | null = null;
    let display: DisplayClaims | null = null; // màn hình khách / hộp QR đã xác thực
    const timer = setTimeout(() => ws.close(4401, 'Chưa xác thực'), AUTH_TIMEOUT_MS);

    ws.on('message', (raw) => {
      if (conn || display) return; // sau khi xác thực, client không cần gửi gì
      let msg: { type?: string; token?: string; deviceId?: string };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return ws.close(4400, 'Sai định dạng');
      }
      if (msg.type === 'display-auth') {
        verifyDisplayToken(msg.token ?? '')
          .then(async (c) => {
            await acceptDisplay(c, req.headers['user-agent']);
            return c;
          })
          .then(
            (c) => {
              clearTimeout(timer);
              if (ws.readyState !== ws.OPEN) return;
              display = c;
              ws.on('pong', () => undefined);
              ws.send(JSON.stringify({ type: 'ready' }));
              addDisplay(c, ws);
            },
            (err: Error) => {
              clearTimeout(timer);
              ws.close(4401, err.message.slice(0, 120));
            },
          );
        return;
      }
      if (msg.type !== 'auth') return ws.close(4400, 'Cần xác thực trước');
      authPos(msg.token ?? '', msg.deviceId).then(
        (claims) => {
          clearTimeout(timer);
          if (ws.readyState !== ws.OPEN) return;
          conn = { ws, tenantId: claims.tenant.id, alive: true };
          let set = byTenant.get(conn.tenantId);
          if (!set) byTenant.set(conn.tenantId, (set = new Set()));
          set.add(conn);
          ws.on('pong', () => conn && (conn.alive = true));
          ws.send(JSON.stringify({ type: 'ready' }));
        },
        (err: Error) => {
          clearTimeout(timer);
          ws.close(4401, err.message.slice(0, 120));
        },
      );
    });

    ws.on('close', () => {
      clearTimeout(timer);
      if (display) removeDisplay(display, ws);
      if (!conn) return;
      const set = byTenant.get(conn.tenantId);
      set?.delete(conn);
      if (set?.size === 0) byTenant.delete(conn.tenantId);
    });
    ws.on('error', () => ws.terminate());
  });

  // Ping định kỳ: máy mất mạng không báo đóng → dọn kết nối chết.
  const ping = setInterval(() => {
    for (const set of byTenant.values()) {
      for (const c of set) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
    }
  }, PING_MS);

  return {
    connections: (tenantId) => byTenant.get(tenantId)?.size ?? 0,
    async close() {
      closed = true;
      clearInterval(ping);
      for (const c of wss.clients) c.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      if (listener) {
        await listener.query(`UNLISTEN ${CHANNEL}`).catch(() => undefined);
        listener.release();
        listener = null;
      }
    },
  };
}
