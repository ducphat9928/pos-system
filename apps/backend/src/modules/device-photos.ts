/**
 * Ảnh lắp đặt / bảo hành thiết bị (bước G+) — lưu trên ổ đĩa máy chủ: UPLOADS_DIR/devices/<deviceId>/<uuid>.<ext>.
 * - POST /admin/devices/:id/photos?caption=   thân request là file ảnh (image/jpeg|png|webp, ≤ 8 MB) → sự kiện 'photo'
 * - GET  /admin/devices/:id/photos/:file      tải ảnh (cần đăng nhập Admin / kỹ thuật viên)
 * Trình duyệt không gọi thẳng backend: web chuyển tiếp qua route handler (kèm token trong cookie).
 */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { HttpError, notFound, route } from '../http/errors.js';

export const devicePhotosRouter = Router();
devicePhotosRouter.use(requireAdmin());

const MAX_BYTES = 8 * 1024 * 1024;
const FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

export function uploadsDir(): string {
  return isAbsolute(config.UPLOADS_DIR) ? config.UPLOADS_DIR : resolve(fileURLToPath(new URL('../..', import.meta.url)), config.UPLOADS_DIR);
}

/** Nhận dạng ảnh theo byte đầu file (không tin Content-Type). */
export function imageExt(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

devicePhotosRouter.post(
  '/devices/:id/photos',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_BYTES }),
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const caption = z.string().trim().max(500).optional().parse(req.query['caption']) || null;
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, 'Gửi ảnh JPEG / PNG / WEBP (tối đa 8 MB)');
    const ext = imageExt(body);
    if (!ext) throw new HttpError(400, 'File không phải ảnh JPEG / PNG / WEBP');

    const out = await withAdmin(async (db) => {
      const d = await db.query<{ tenant_id: string | null }>('SELECT tenant_id FROM devices WHERE id = $1', [id]);
      if (!d.rows[0]) throw notFound('Không tìm thấy thiết bị');
      const file = `${randomUUID()}.${ext}`;
      const dir = join(uploadsDir(), 'devices', id);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, file), body);
      const e = await db.query<{ id: string; createdAt: string }>(
        `INSERT INTO device_events (device_id, tenant_id, type, note, photos, actor_id) VALUES ($1, $2, 'photo', $3, $4, $5)
         RETURNING id, created_at AS "createdAt"`,
        [id, d.rows[0].tenant_id, caption, [file], req.admin!.sub],
      );
      return { eventId: e.rows[0]!.id, file, createdAt: e.rows[0]!.createdAt };
    });
    res.status(201).json(out);
  }),
);

devicePhotosRouter.get(
  '/devices/:id/photos/:file',
  route(async (req, res) => {
    const id = z.uuid('Mã không hợp lệ').parse(req.params['id']);
    const file = String(req.params['file']);
    if (!FILE_RE.test(file)) throw notFound('Không tìm thấy ảnh');
    // Chỉ phục vụ ảnh đã ghi trong nhật ký của đúng thiết bị này.
    const known = await withAdmin((db) => db.query('SELECT 1 FROM device_events WHERE device_id = $1 AND $2 = ANY(photos)', [id, file]));
    const path = join(uploadsDir(), 'devices', id, file);
    if (!known.rowCount || !existsSync(path)) throw notFound('Không tìm thấy ảnh');
    res.set('cache-control', 'private, max-age=86400');
    res.sendFile(path);
  }),
);
