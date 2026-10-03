import { useEffect, useRef, useState } from 'react';
import { Alert } from '@pos/ui';
import { Sheet } from './Sheet';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
declare const BarcodeDetector: { new (opts?: { formats?: string[] }): BarcodeDetectorLike } | undefined;

/** Máy có quét mã bằng camera không (BarcodeDetector: Chrome Android, Safari 17+ chưa có). */
export const canScan = () => typeof BarcodeDetector !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf', 'codabar'];

/**
 * Quét mã vạch / serial bằng camera sau. Đọc được một mã → rung nhẹ, gọi onCode; `continuous` = quét liên tục
 * (bán nhiều món), cùng một mã phải rời khung 1,5 giây mới nhận lại.
 */
export function Scanner({ onCode, onClose, continuous = false }: { onCode: (code: string) => void; onClose: () => void; continuous?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!canScan()) {
      setError('Trình duyệt này chưa hỗ trợ quét mã bằng camera — hãy dùng Chrome trên Android, hoặc gõ mã vào ô tìm kiếm.');
      return;
    }
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    const seen = new Map<string, number>();
    const detector = new BarcodeDetector!({ formats: FORMATS });

    const tick = async () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2) {
        try {
          const codes = await detector.detect(v);
          const now = Date.now();
          for (const c of codes) {
            const code = c.rawValue.trim();
            if (!code || now - (seen.get(code) ?? 0) < 1500) {
              if (code) seen.set(code, now);
              continue;
            }
            seen.set(code, now);
            navigator.vibrate?.(60);
            setLast(code);
            onCodeRef.current(code);
            if (!continuous) return;
          }
        } catch {
          /* khung hình lỗi — bỏ qua */
        }
      }
      timer = window.setTimeout(() => void tick(), 120);
    };

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        void tick();
      })
      .catch(() => setError('Không mở được camera — cho phép app dùng camera trong cài đặt trình duyệt.'));

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [continuous]);

  return (
    <Sheet title="Quét mã" onClose={onClose}>
      {error ? (
        <Alert>{error}</Alert>
      ) : (
        <div className="m-scan">
          <video ref={video} playsInline muted />
          <div className="m-scan__frame" />
          <div className="m-scan__hint">{last ? `Đã đọc: ${last}` : 'Đưa mã vạch vào khung'}</div>
        </div>
      )}
    </Sheet>
  );
}
