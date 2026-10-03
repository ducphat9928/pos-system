import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Crop, Maximize, Minimize, ZoomIn, ZoomOut } from 'lucide-react';
import { Button, Modal } from '@pos/ui';
import { canvasToWebp } from '../../lib/image';
import './products.css';

/** Cạnh khung cắt trên màn hình (px CSS) và cạnh ảnh xuất ra (px). */
const VIEW = 300;
const OUT = 400;
const MAX_ZOOM = 5;

interface View {
  /** Hệ số phóng so với "lấp đầy khung" (1 = cạnh ngắn vừa khít khung). */
  zoom: number;
  /** Góc trên-trái của ảnh so với khung (px CSS). */
  x: number;
  y: number;
}

/**
 * Cắt ảnh sản phẩm thành hình vuông — ảnh hiển thị ở ô vuông (danh sách, Chọn nhanh) nên cắt trước cho đúng phần cần thấy.
 * Kéo để di chuyển, lăn chuột / thanh trượt để phóng to. Thu nhỏ hết = giữ nguyên cả ảnh, phần thừa nền trắng.
 */
export function ImageCropModal({
  file,
  onCancel,
  onDone,
}: {
  file: Blob;
  onCancel: () => void;
  onDone: (webp: Uint8Array) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => {
    let bmp: ImageBitmap | null = null;
    let cancelled = false;
    createImageBitmap(file, { imageOrientation: 'from-image' })
      .then((b) => {
        if (cancelled) return b.close();
        bmp = b;
        setBitmap(b);
        setView(clamp(b, { zoom: 1, x: 0, y: 0 }, true));
      })
      .catch(() => setError('Không đọc được ảnh này'));
    return () => {
      cancelled = true;
      bmp?.close();
    };
  }, [file]);

  const minZoom = bitmap ? Math.min(bitmap.width, bitmap.height) / Math.max(bitmap.width, bitmap.height) : 1;

  // Vẽ lại khung xem trước theo devicePixelRatio cho nét.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !bitmap) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = VIEW * dpr;
    c.height = VIEW * dpr;
    draw(c.getContext('2d')!, bitmap, view, dpr);
  }, [bitmap, view]);

  /** Phóng quanh tâm khung (giữ điểm ở giữa đứng yên). */
  const zoomTo = (zoom: number) => {
    if (!bitmap) return;
    setView((v) => {
      const z = Math.min(MAX_ZOOM, Math.max(minZoom, zoom));
      const k = z / v.zoom;
      const c = VIEW / 2;
      return clamp(bitmap, { zoom: z, x: c - (c - v.x) * k, y: c - (c - v.y) * k });
    });
  };

  // Lăn chuột để phóng — cần listener không passive mới chặn được cuộn modal.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomTo(view.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !bitmap) return;
    setView((v) => clamp(bitmap, { ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const done = async () => {
    if (!bitmap) return;
    setBusy(true);
    try {
      const out = document.createElement('canvas');
      out.width = OUT;
      out.height = OUT;
      draw(out.getContext('2d')!, bitmap, view, OUT / VIEW);
      onDone(await canvasToWebp(out));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  // Thang trượt theo log để đoạn phóng nhỏ không bị dồn sát đầu thanh.
  const toSlider = (z: number) => Math.log(z / minZoom) / Math.log(MAX_ZOOM / minZoom);
  const fromSlider = (t: number) => minZoom * Math.pow(MAX_ZOOM / minZoom, t);

  return (
    <Modal
      title="Cắt ảnh sản phẩm"
      subtitle="Kéo để chọn phần hiển thị, lăn chuột để phóng to / thu nhỏ"
      size="sm"
      dismissable={false}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Huỷ
          </Button>
          <Button variant="primary" icon={Crop} loading={busy} disabled={!bitmap} onClick={() => void done()}>
            Dùng ảnh này
          </Button>
        </>
      }
    >
      {error ? (
        <p className="muted">{error}</p>
      ) : (
        <div className="image-crop">
          <div className="image-crop__frame" style={{ width: VIEW, height: VIEW }}>
            <canvas
              ref={canvas}
              style={{ width: VIEW, height: VIEW }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
            <span className="image-crop__grid" aria-hidden />
          </div>
          <div className="image-crop__zoom">
            <ZoomOut size={16} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={bitmap ? toSlider(view.zoom) : 0}
              disabled={!bitmap}
              onChange={(e) => zoomTo(fromSlider(Number(e.target.value)))}
              aria-label="Phóng to"
            />
            <ZoomIn size={16} />
          </div>
          <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <Button size="sm" variant="ghost" icon={Minimize} disabled={!bitmap} onClick={() => bitmap && setView(clamp(bitmap, { zoom: minZoom, x: 0, y: 0 }, true))}>
              Vừa cả ảnh
            </Button>
            <Button size="sm" variant="ghost" icon={Maximize} disabled={!bitmap} onClick={() => bitmap && setView(clamp(bitmap, { zoom: 1, x: 0, y: 0 }, true))}>
              Lấp đầy khung
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Tỉ lệ px CSS / px ảnh khi zoom = 1: cạnh ngắn vừa khít khung. */
const baseScale = (b: ImageBitmap) => VIEW / Math.min(b.width, b.height);

/** Giữ ảnh luôn phủ khung theo chiều nào nó đủ lớn; chiều nhỏ hơn khung thì canh giữa. center = canh giữa từ đầu. */
function clamp(b: ImageBitmap, v: View, center = false): View {
  const s = baseScale(b) * v.zoom;
  const w = b.width * s;
  const h = b.height * s;
  const fit = (pos: number, size: number) =>
    size <= VIEW ? (VIEW - size) / 2 : center ? (VIEW - size) / 2 : Math.min(0, Math.max(VIEW - size, pos));
  return { zoom: v.zoom, x: fit(v.x, w), y: fit(v.y, h) };
}

/** Vẽ phần ảnh trong khung lên ctx, phóng theo k (dpr khi xem trước, OUT/VIEW khi xuất). Nền trắng cho phần thừa. */
function draw(ctx: CanvasRenderingContext2D, b: ImageBitmap, v: View, k: number) {
  const s = baseScale(b) * v.zoom;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(b, v.x * k, v.y * k, b.width * s * k, b.height * s * k);
}
