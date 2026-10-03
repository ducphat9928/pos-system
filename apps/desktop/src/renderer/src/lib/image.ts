/** URL hiển thị ảnh sản phẩm (main phục vụ qua giao thức posimg://). */
export const productImageUrl = (name: string | null | undefined) => (name ? `posimg://${name}` : null);

/**
 * Thu nhỏ ảnh (chụp điện thoại 3–8 MB) về cạnh dài ≤ 400px, WebP chất lượng 0.8 → thường 15–30 KB.
 * Làm ngay trên máy POS nên máy chủ chỉ nhận ảnh nhỏ.
 */
export async function toWebp(file: Blob, maxSide = 400, quality = 0.8): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh'))), 'image/webp', quality),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
