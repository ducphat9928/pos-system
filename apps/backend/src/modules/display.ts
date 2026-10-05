/**
 * Màn hình khách / hộp QR (thiết bị quầy): máy tính bảng / điện thoại cũ đặt trên quầy, hiện giỏ hàng, mã VietQR
 * và đọc "Đã nhận … đồng" — thay cho hộp QR chuyên dụng. Mỗi thiết bị ghép với một máy POS (display_devices).
 * - POST   /pos/display/pair             (license máy POS) → mã ghép 6 số, hiệu lực 10 phút
 * - POST   /public/display/claim          { code } → token thiết bị (đi theo đúng máy POS đó) + tạo bản ghi thiết bị
 * - POST   /pos/display/state             (license) { state } → đẩy tới các thiết bị đã ghép (WebSocket /pos/stream, "display-auth")
 * - GET    /pos/display/devices           (license) danh sách thiết bị của máy POS này: tên, đang kết nối, lần cuối thấy
 * - PATCH  /pos/display/devices/:id       { name }   đổi tên
 * - DELETE /pos/display/devices/:id       gỡ thiết bị — ngắt kết nối, token không dùng được nữa
 * Trạng thái hiển thị giữ trong bộ nhớ (1 máy chủ) — thiết bị mới kết nối nhận ngay trạng thái gần nhất.
 */
import { randomInt } from 'node:crypto';
import { Router, type Request } from 'express';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { looseAccountNo } from '../http/validate.js';
import { DISPLAY_MAX_LINES, type DisplayState } from '@pos/shared-types';
import { signDisplayToken, type DisplayClaims } from '../auth/jwt.js';
import { config } from '../config.js';
import { withTenant } from '../db/pool.js';
import { HttpError, route } from '../http/errors.js';
import { authPos } from './pos.js';

// ---------- Kết nối thiết bị (dùng trong realtime/index.ts) ----------

/** installationId → (deviceId → socket) */
const screens = new Map<string, Map<string, Set<WebSocket>>>();
const lastState = new Map<string, DisplayState>();

export function addDisplay(c: DisplayClaims, ws: WebSocket): void {
  let byDevice = screens.get(c.installationId);
  if (!byDevice) screens.set(c.installationId, (byDevice = new Map()));
  let set = byDevice.get(c.sub);
  if (!set) byDevice.set(c.sub, (set = new Set()));
  set.add(ws);
  const last = lastState.get(c.installationId);
  if (last) ws.send(JSON.stringify({ type: 'display', state: last }));
}

export function removeDisplay(c: DisplayClaims, ws: WebSocket): void {
  const byDevice = screens.get(c.installationId);
  const set = byDevice?.get(c.sub);
  set?.delete(ws);
  if (set?.size === 0) byDevice!.delete(c.sub);
  if (byDevice?.size === 0) screens.delete(c.installationId);
}

const isOnline = (installationId: string, deviceId: string) => (screens.get(installationId)?.get(deviceId)?.size ?? 0) > 0;

function publish(installationId: string, state: DisplayState): number {
  lastState.set(installationId, state);
  const msg = JSON.stringify({ type: 'display', state });
  let n = 0;
  for (const set of screens.get(installationId)?.values() ?? []) {
    for (const ws of set) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
        n++;
      }
    }
  }
  return n;
}

/**
 * Thiết bị còn được dùng không: chưa bị gỡ và máy POS chưa bị thu hồi. Ghi lần cuối thấy.
 * Gọi khi thiết bị kết nối WebSocket.
 */
export async function acceptDisplay(c: DisplayClaims, userAgent: string | undefined): Promise<void> {
  await withTenant(c.tenantId, async (db) => {
    const r = await db.query<{ revoked_at: Date | null; pos_revoked: Date | null }>(
      `SELECT d.revoked_at, i.revoked_at AS pos_revoked
       FROM display_devices d JOIN pos_installations i ON i.id = d.installation_id
       WHERE d.id = $1 AND d.installation_id = $2`,
      [c.sub, c.installationId],
    );
    const row = r.rows[0];
    if (!row || row.revoked_at) throw new Error('Thiết bị đã bị gỡ — ghép lại trên máy bán hàng');
    if (row.pos_revoked) throw new Error('Máy bán hàng đã bị thu hồi — ghép lại màn hình');
    await db.query('UPDATE display_devices SET last_seen_at = now(), user_agent = COALESCE($2, user_agent) WHERE id = $1', [c.sub, userAgent?.slice(0, 300) ?? null]);
  });
}

// ---------- API ----------

const PAIR_MINUTES = 10;
const pairCodes = new Map<string, { installationId: string; tenantId: string; shopName: string; terminalNo: number | null; until: number }>();
const claimFails = new Map<string, { count: number; until: number }>();

async function posClaims(req: Request) {
  const header = req.headers.authorization ?? '';
  return authPos(header.startsWith('Bearer ') ? header.slice(7) : '', req.headers['x-device-id']);
}

export const posDisplayRouter = Router();

posDisplayRouter.post(
  '/display/pair',
  route(async (req, res) => {
    const claims = await posClaims(req);
    const now = Date.now();
    for (const [c, v] of pairCodes) if (v.until < now) pairCodes.delete(c);
    let code = '';
    do code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    while (pairCodes.has(code));
    const until = now + PAIR_MINUTES * 60_000;
    pairCodes.set(code, { installationId: claims.sub, tenantId: claims.tenant.id, shopName: claims.tenant.name, terminalNo: claims.terminalNo ?? null, until });
    // Trang màn hình khách trên web — mã QR của đường dẫn này (kèm mã ghép) cho máy tính bảng quét là ghép xong
    const web = (config.PUBLIC_WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
    res.json({ code, expiresAt: new Date(until).toISOString(), url: `${web}/man-hinh-khach?code=${code}` });
  }),
);

const lineSchema = z.object({ name: z.string().max(200), qty: z.number(), total: z.number() });
const stateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idle'), shopName: z.string().max(200) }),
  z.object({
    kind: z.literal('cart'),
    shopName: z.string().max(200),
    lines: z.array(lineSchema).max(DISPLAY_MAX_LINES),
    itemCount: z.number(),
    discount: z.number(),
    total: z.number(),
  }),
  z.object({
    kind: z.literal('qr'),
    shopName: z.string().max(200),
    amount: z.number().int().positive(),
    orderCode: z.string().max(40),
    bankBin: z.string().max(10),
    bankName: z.string().max(100),
    accountNo: looseAccountNo(30),
    accountName: z.string().max(60),
  }),
  z.object({ kind: z.literal('paid'), shopName: z.string().max(200), amount: z.number(), method: z.enum(['cash', 'vietqr', 'card']), change: z.number() }),
]);

posDisplayRouter.post(
  '/display/state',
  route(async (req, res) => {
    const claims = await posClaims(req);
    const { state } = z.object({ state: stateSchema }).parse(req.body);
    res.json({ displays: publish(claims.sub, state) });
  }),
);

posDisplayRouter.get(
  '/display/devices',
  route(async (req, res) => {
    const claims = await posClaims(req);
    const r = await withTenant(claims.tenant.id, (db) =>
      db.query<{ id: string; name: string; userAgent: string | null; createdAt: Date; lastSeenAt: Date | null }>(
        `SELECT id, name, user_agent AS "userAgent", created_at AS "createdAt", last_seen_at AS "lastSeenAt"
         FROM display_devices WHERE installation_id = $1 AND revoked_at IS NULL ORDER BY created_at`,
        [claims.sub],
      ),
    );
    res.json(r.rows.map((d) => ({ ...d, online: isOnline(claims.sub, d.id) })));
  }),
);

posDisplayRouter.patch(
  '/display/devices/:id',
  route(async (req, res) => {
    const claims = await posClaims(req);
    const { name } = z.object({ name: z.string().trim().min(1, 'Nhập tên thiết bị').max(60) }).parse(req.body);
    const r = await withTenant(claims.tenant.id, (db) =>
      db.query('UPDATE display_devices SET name = $3 WHERE id = $1 AND installation_id = $2 AND revoked_at IS NULL', [String(req.params['id']), claims.sub, name]),
    );
    if (!r.rowCount) throw new HttpError(404, 'Không tìm thấy thiết bị');
    res.json({ ok: true });
  }),
);

posDisplayRouter.delete(
  '/display/devices/:id',
  route(async (req, res) => {
    const claims = await posClaims(req);
    const id = String(req.params['id']);
    const r = await withTenant(claims.tenant.id, (db) =>
      db.query('UPDATE display_devices SET revoked_at = now() WHERE id = $1 AND installation_id = $2 AND revoked_at IS NULL', [id, claims.sub]),
    );
    if (!r.rowCount) throw new HttpError(404, 'Không tìm thấy thiết bị');
    for (const ws of screens.get(claims.sub)?.get(id) ?? []) ws.close(4401, 'Thiết bị đã bị gỡ');
    res.json({ ok: true });
  }),
);

export const publicDisplayRouter = Router();

publicDisplayRouter.post(
  '/claim',
  route(async (req, res) => {
    const ip = req.ip ?? 'unknown';
    const f = claimFails.get(ip);
    if (f && f.count >= 20 && f.until > Date.now()) throw new HttpError(429, 'Nhập sai quá nhiều lần, thử lại sau 15 phút');
    const { code } = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Mã ghép gồm 6 chữ số') }).parse(req.body);
    const p = pairCodes.get(code);
    if (!p || p.until < Date.now()) {
      claimFails.set(ip, { count: (f && f.until > Date.now() ? f.count : 0) + 1, until: Date.now() + 15 * 60_000 });
      throw new HttpError(400, 'Mã ghép không đúng hoặc đã hết hạn — lấy mã mới trên máy bán hàng');
    }
    pairCodes.delete(code); // dùng một lần
    const device = await withTenant(p.tenantId, async (db) => {
      const n = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM display_devices WHERE installation_id = $1', [p.installationId]);
      const r = await db.query<{ id: string; name: string }>(
        'INSERT INTO display_devices (tenant_id, installation_id, name, user_agent) VALUES ($1, $2, $3, $4) RETURNING id, name',
        [p.tenantId, p.installationId, `Hộp QR ${n.rows[0]!.n + 1}`, req.headers['user-agent']?.slice(0, 300) ?? null],
      );
      return r.rows[0]!;
    });
    const token = await signDisplayToken({ sub: device.id, tenantId: p.tenantId, installationId: p.installationId });
    res.json({ token, deviceId: device.id, name: device.name, shopName: p.shopName, terminalNo: p.terminalNo });
  }),
);
