/**
 * Service worker app bán hàng — để mở được app khi mất mạng:
 * - Trang (index.html): lấy mạng trước, mất mạng thì dùng bản đã lưu.
 * - File build trong assets/ (tên có mã băm, không đổi nội dung): lưu lần đầu, sau đó dùng bản đã lưu.
 * - img/<sha256>.webp: ảnh sản phẩm do Worker lưu trong cache "pos-images" (src/worker/product-images.ts).
 * Không đụng tới yêu cầu gọi máy chủ (khác origin hoặc ngoài phạm vi /app/).
 */
const SHELL = 'pos-shell-v3';
const IMAGES = 'pos-images';
const scope = new URL(self.registration.scope);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pos-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    // Ghi cache lỗi (đầy bộ nhớ…) không được làm hỏng phản hồi
    if (res.ok) await cache.put(req, res.clone()).catch(() => undefined);
    return res;
  } catch (err) {
    const hit = (await cache.match(req)) ?? (await cache.match(new URL('./', scope).toString()));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone()).catch(() => undefined);
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const rel = url.pathname.slice(scope.pathname.length);

  if (rel.startsWith('img/')) {
    event.respondWith(
      caches
        .open(IMAGES)
        .then((c) => c.match(url.origin + url.pathname))
        .then((hit) => hit ?? new Response('', { status: 404 })),
    );
  } else if (req.mode === 'navigate' || rel === '' || rel === 'index.html' || rel === 'manifest.webmanifest') {
    event.respondWith(networkFirst(req));
  } else if (rel.startsWith('assets/') || /^icon[\w-]*\.svg$/.test(rel)) {
    event.respondWith(cacheFirst(req));
  }
  // Còn lại (vd module của Vite khi chạy dev) để trình duyệt tự tải
});
