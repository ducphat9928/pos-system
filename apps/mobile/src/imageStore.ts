/**
 * Ảnh sản phẩm khi KHÔNG có service worker (bản APK — Capacitor Android không chạy service worker; hoặc lần đầu
 * mở trên trình duyệt khi service worker chưa nhận trang): đọc thẳng Cache Storage "pos-images"
 * (Worker ghi — src/worker/product-images.ts) thành blob URL. Có service worker thì dùng đường dẫn /app/img/<tên>.
 */
import { useSyncExternalStore } from 'react';

const CACHE = 'pos-images';
const urls = new Map<string, string>();
const subs = new Set<() => void>();
let version = 0;

const swActive = () => typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller;

export function imageSrc(name: string | null | undefined): string | null {
  if (!name) return null;
  if (swActive()) return `${import.meta.env.BASE_URL}img/${name}`;
  return urls.get(name) ?? null;
}

let running: Promise<void> | null = null;

/** Nạp ảnh mới có trong cache (ảnh vừa chụp, ảnh máy khác vừa đồng bộ về). */
export function refreshImages(): Promise<void> {
  if (swActive() || typeof caches === 'undefined') return Promise.resolve();
  running ??= (async () => {
    try {
      const cache = await caches.open(CACHE);
      let changed = false;
      for (const req of await cache.keys()) {
        const name = req.url.split('/').pop()!;
        if (urls.has(name)) continue;
        const res = await cache.match(req);
        if (!res) continue;
        urls.set(name, URL.createObjectURL(await res.blob()));
        changed = true;
      }
      if (changed) {
        version++;
        subs.forEach((f) => f());
      }
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Component hiện ảnh dùng hook này để vẽ lại khi có ảnh mới. */
export function useImagesVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => version,
  );
}

if (typeof window !== 'undefined') {
  void refreshImages();
  setInterval(() => void refreshImages(), 20_000);
}
