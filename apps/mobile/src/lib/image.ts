/**
 * Thay apps/desktop/src/renderer/src/lib/image.ts khi app mobile dùng lại form sản phẩm của desktop:
 * ảnh hiển thị qua service worker (/app/img/<sha256>.webp, Cache Storage) thay vì giao thức posimg:// của Electron.
 */
export const productImageUrl = (name: string | null | undefined) => (name ? `${import.meta.env.BASE_URL}img/${name}` : null);

/** Mã hoá canvas thành WebP chất lượng 0.8 (giống desktop) — ảnh 400×400 thường 15–30 KB. */
export async function canvasToWebp(canvas: HTMLCanvasElement, quality = 0.8): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh'))), 'image/webp', quality),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
