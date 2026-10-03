/** URL hiển thị ảnh sản phẩm (main phục vụ qua giao thức posimg://). */
export const productImageUrl = (name: string | null | undefined) => (name ? `posimg://${name}` : null);

/**
 * Mã hoá canvas thành WebP chất lượng 0.8 — ảnh sản phẩm 400×400 thường 15–30 KB.
 * Làm ngay trên máy POS nên máy chủ chỉ nhận ảnh nhỏ.
 */
export async function canvasToWebp(canvas: HTMLCanvasElement, quality = 0.8): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh'))), 'image/webp', quality),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
