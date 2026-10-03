/**
 * Thay apps/desktop/src/main/product-images.ts trong Worker.
 * Ảnh lưu trong Cache Storage "pos-images" với khoá /app/img/<sha256>.webp — service worker (public/sw.js)
 * trả thẳng ảnh cho <img src="img/<tên>">, nên giao diện không cần đọc qua Worker.
 * Đồng bộ ảnh với máy chủ giống desktop: GET 404 → PUT trước khi đẩy sản phẩm; kéo về ảnh còn thiếu.
 */
import type { ID, Product } from '@pos/shared-types';
import { getDb, getDeviceId, nowIso } from '../../../desktop/src/main/db/database';
import { posConnection } from '../../../desktop/src/main/license';
import { getProduct } from '../../../desktop/src/main/repos/products';

const CACHE = 'pos-images';
const NAME_RE = /^[0-9a-f]{64}\.webp$/;
const MAX_BYTES = 200 * 1024;
const keyOf = (name: string) => new URL(`${import.meta.env.BASE_URL}img/${name}`, self.location.origin).toString();

async function sha256Name(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return `${[...d].map((x) => x.toString(16).padStart(2, '0')).join('')}.webp`;
}

function isWebp(b: Uint8Array): boolean {
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  return b.length > 12 && s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP';
}

async function put(name: string, bytes: Uint8Array): Promise<void> {
  const cache = await caches.open(CACHE);
  // Tên = mã băm nội dung: đã có thì không cần ghi lại (Chrome còn báo "Entry already exists" nếu ghi trùng lúc đang ghi)
  if (await cache.match(keyOf(name))) return;
  try {
    await cache.put(keyOf(name), new Response(new Blob([bytes as BlobPart], { type: 'image/webp' }), { headers: { 'content-type': 'image/webp' } }));
  } catch (err) {
    if (!(await cache.match(keyOf(name)))) throw err;
  }
}

async function has(name: string): Promise<boolean> {
  return !!(await (await caches.open(CACHE)).match(keyOf(name)));
}

export async function setProductImage(productId: ID, bytes: Uint8Array | null): Promise<Product> {
  if (!getProduct(productId)) throw new Error('Không tìm thấy sản phẩm');
  let name: string | null = null;
  if (bytes) {
    if (!isWebp(bytes)) throw new Error('Ảnh phải ở dạng WebP');
    if (bytes.length > MAX_BYTES) throw new Error('Ảnh quá lớn (tối đa 200 KB sau khi thu nhỏ)');
    name = await sha256Name(bytes);
    await put(name, bytes);
  }
  getDb()
    .prepare('UPDATE products SET image = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ?')
    .run(name, nowIso(), getDeviceId(), productId);
  return getProduct(productId)!;
}

async function imageRequest(method: 'GET' | 'PUT', name: string, body?: Uint8Array): Promise<Response | null> {
  const c = posConnection();
  if (!c) return null;
  return fetch(`${c.serverUrl.replace(/\/+$/, '')}/sync/images/${name}`, {
    method,
    headers: { authorization: `Bearer ${c.token}`, 'x-device-id': c.deviceId, ...(body ? { 'content-type': 'image/webp' } : {}) },
    body: body ? new Blob([body as BlobPart], { type: 'image/webp' }) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
}

export async function uploadImages(names: string[]): Promise<void> {
  const cache = await caches.open(CACHE);
  for (const name of new Set(names)) {
    if (!NAME_RE.test(name)) continue;
    const local = await cache.match(keyOf(name));
    if (!local) continue;
    try {
      const head = await imageRequest('GET', name);
      if (!head || head.status !== 404) continue;
      const res = await imageRequest('PUT', name, new Uint8Array(await local.arrayBuffer()));
      if (res && !res.ok) console.warn(`[images] tải lên ${name} lỗi ${res.status}`);
    } catch (err) {
      console.warn('[images] tải lên lỗi:', (err as Error).message);
    }
  }
}

export async function downloadMissingImages(limit = 50): Promise<number> {
  const rows = getDb().prepare('SELECT DISTINCT image FROM products WHERE image IS NOT NULL AND deleted_at IS NULL').all() as { image: string }[];
  let n = 0;
  for (const { image } of rows) {
    if (n >= limit) break;
    if (!NAME_RE.test(image) || (await has(image))) continue;
    try {
      const res = await imageRequest('GET', image);
      if (!res?.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      // Chỉ lưu khi nội dung khớp mã băm (tên file)
      if ((await sha256Name(bytes)) === image) {
        await put(image, bytes);
        n++;
      }
    } catch (err) {
      console.warn('[images] tải về lỗi:', (err as Error).message);
    }
  }
  return n;
}
