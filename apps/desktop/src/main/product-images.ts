/**
 * Ảnh sản phẩm (bước V) — nhẹ cho máy và máy chủ:
 * - Renderer thu nhỏ ảnh về ~400px WebP (15–30 KB) trước khi gửi; main chỉ nhận WebP ≤ 200 KB.
 * - File lưu theo mã băm nội dung: <userData>/product-images/<sha256>.webp; products.image = tên file (đồng bộ như cột thường).
 * - Hiển thị qua giao thức posimg://<tên file> (CSP img-src có posimg:).
 * - Đồng bộ: trước khi đẩy sản phẩm, ảnh nào máy chủ chưa có mới tải lên (GET 404 → PUT);
 *   kéo sản phẩm máy khác về, ảnh nào máy này chưa có thì tải về nền. Lỗi ảnh không chặn đồng bộ dữ liệu.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, net, protocol } from 'electron';
import type { ID, Product } from '@pos/shared-types';
import { getDb, getDeviceId, nowIso } from './db/database';
import { posConnection } from './license';
import { getProduct } from './repos/products';

export const IMAGE_SCHEME = 'posimg';
const NAME_RE = /^[0-9a-f]{64}\.webp$/;
const MAX_BYTES = 200 * 1024;

let dir = '';
function imagesDir(): string {
  if (!dir) {
    dir = join(app.getPath('userData'), 'product-images');
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/** Gọi TRƯỚC app ready. */
export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/** Gọi SAU app ready: posimg://<sha256>.webp → file trong thư mục ảnh. */
export function handleImageScheme(): void {
  protocol.handle(IMAGE_SCHEME, (req) => {
    const name = new URL(req.url).hostname;
    const path = join(imagesDir(), name);
    if (!NAME_RE.test(name) || !existsSync(path)) return new Response('Không có ảnh', { status: 404 });
    return net.fetch(pathToFileURL(path).toString());
  });
}

function isWebp(b: Uint8Array): boolean {
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  return b.length > 12 && s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP';
}

/** Đặt / xoá ảnh sản phẩm. `bytes` = WebP đã thu nhỏ ở renderer. */
export function setProductImage(productId: ID, bytes: Uint8Array | null): Product {
  const product = getProduct(productId);
  if (!product) throw new Error('Không tìm thấy sản phẩm');
  let name: string | null = null;
  if (bytes) {
    const buf = Buffer.from(bytes);
    if (!isWebp(buf)) throw new Error('Ảnh phải ở dạng WebP');
    if (buf.length > MAX_BYTES) throw new Error('Ảnh quá lớn (tối đa 200 KB sau khi thu nhỏ)');
    name = `${createHash('sha256').update(buf).digest('hex')}.webp`;
    const path = join(imagesDir(), name);
    if (!existsSync(path)) writeFileSync(path, buf);
  }
  getDb()
    .prepare('UPDATE products SET image = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ?')
    .run(name, nowIso(), getDeviceId(), productId);
  return getProduct(productId)!;
}

async function imageRequest(method: 'GET' | 'PUT', name: string, body?: Buffer): Promise<Response | null> {
  const c = posConnection();
  if (!c) return null;
  return fetch(`${c.serverUrl.replace(/\/+$/, '')}/sync/images/${name}`, {
    method,
    headers: { authorization: `Bearer ${c.token}`, 'x-device-id': c.deviceId, ...(body ? { 'content-type': 'image/webp' } : {}) },
    body: body ? new Blob([new Uint8Array(body)], { type: 'image/webp' }) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
}

/** Ảnh của các sản phẩm sắp đẩy lên: máy chủ chưa có thì tải lên. */
export async function uploadImages(names: string[]): Promise<void> {
  for (const name of new Set(names)) {
    if (!NAME_RE.test(name)) continue;
    const path = join(imagesDir(), name);
    if (!existsSync(path)) continue;
    try {
      const head = await imageRequest('GET', name);
      if (!head || head.status !== 404) continue;
      const res = await imageRequest('PUT', name, readFileSync(path));
      if (res && !res.ok) console.warn(`[images] tải lên ${name} lỗi ${res.status}`);
    } catch (err) {
      console.warn('[images] tải lên lỗi:', (err as Error).message);
    }
  }
}

/** Ảnh sản phẩm (của máy khác) chưa có trên máy này → tải về. Trả về số ảnh đã tải. */
export async function downloadMissingImages(limit = 50): Promise<number> {
  const rows = getDb().prepare('SELECT DISTINCT image FROM products WHERE image IS NOT NULL AND deleted_at IS NULL').all() as { image: string }[];
  let n = 0;
  for (const { image } of rows) {
    if (n >= limit) break;
    const path = join(imagesDir(), image);
    if (!NAME_RE.test(image) || existsSync(path)) continue;
    try {
      const res = await imageRequest('GET', image);
      if (!res?.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      // Chỉ ghi khi nội dung khớp mã băm (tên file)
      if (`${createHash('sha256').update(buf).digest('hex')}.webp` === image) {
        writeFileSync(path, buf);
        n++;
      }
    } catch (err) {
      console.warn('[images] tải về lỗi:', (err as Error).message);
    }
  }
  return n;
}
