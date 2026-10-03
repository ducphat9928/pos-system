/**
 * In thẳng máy in nhiệt ESC/POS (bước M4): vẽ đúng mẫu HTML hoá đơn (shared/receipt.ts) thành ảnh đen trắng
 * rồi gửi lệnh in ảnh raster (GS v 0). In ảnh nên tiếng Việt có dấu luôn đúng, không phụ thuộc bảng mã của máy in.
 * Máy in 203 dpi: 8 chấm / mm — giấy 58 mm in được 48 mm = 384 chấm, giấy 80 mm in 72 mm = 576 chấm.
 */
import type { PaperWidth } from '@shared/receipt';

const DOTS: Record<PaperWidth, number> = { 58: 384, 80: 576 };

/** Dựng HTML trong iframe ẩn để đo kích thước thật, rồi vẽ lên canvas qua SVG foreignObject. */
export async function rasterizeReceipt(html: string, paperWidth: PaperWidth): Promise<HTMLCanvasElement> {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:10px;border:0;visibility:hidden;';
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = html;
    });
    const doc = frame.contentDocument!;
    await Promise.all([...doc.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))));
    await doc.fonts?.ready;
    const rect = doc.body.getBoundingClientRect();
    const cssWidth = Math.ceil(rect.width);
    const cssHeight = Math.ceil(Math.max(doc.body.scrollHeight, rect.height));

    // foreignObject không có <body>: chuyển CSS của body sang khung bọc .rc
    const style = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n').replace(/\bbody\s*\{/g, '.rc {').replace(/@page[^}]*\}/g, '');
    const inner = new XMLSerializer().serializeToString(doc.body).replace(/^<body[^>]*>|<\/body>$/g, '');
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${cssWidth}" height="${cssHeight}">` +
      `<foreignObject x="0" y="0" width="${cssWidth}" height="${cssHeight}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" class="rc"><style>${escapeXml(style)}</style>${inner}</div>` +
      `</foreignObject></svg>`;

    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Không dựng được ảnh hoá đơn'));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });

    const dots = DOTS[paperWidth];
    const scale = dots / cssWidth;
    const canvas = document.createElement('canvas');
    canvas.width = dots;
    canvas.height = Math.ceil(cssHeight * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    return canvas;
  } finally {
    frame.remove();
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Lệnh ESC/POS: khởi tạo → ảnh raster theo từng dải (máy in nhỏ có bộ đệm hạn chế) → đẩy giấy → cắt (máy không có dao bỏ qua). */
export function canvasToEscPos(canvas: HTMLCanvasElement, threshold = 160): Uint8Array {
  const { width, height } = canvas;
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const out: number[] = [0x1b, 0x40]; // ESC @
  const BAND = 128;
  for (let y0 = 0; y0 < height; y0 += BAND) {
    const rows = Math.min(BAND, height - y0);
    out.push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8); // GS v 0
    for (let y = y0; y < y0 + rows; y++) {
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x >= width) continue;
          const i = (y * width + x) * 4;
          const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
          if (lum < threshold && data[i + 3]! > 0) byte |= 0x80 >> bit;
        }
        out.push(byte);
      }
    }
  }
  out.push(0x1b, 0x64, 0x04); // ESC d 4: đẩy 4 dòng giấy
  out.push(0x1d, 0x56, 0x42, 0x00); // GS V B 0: cắt giấy
  return Uint8Array.from(out);
}

export async function receiptToEscPos(html: string, paperWidth: PaperWidth): Promise<Uint8Array> {
  return canvasToEscPos(await rasterizeReceipt(html, paperWidth));
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
