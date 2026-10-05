'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, ScanLine, X } from 'lucide-react';
import { Alert, Button, Input } from '@pos/ui';

/** BarcodeDetector chưa có trong lib.dom của TypeScript. */
interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => Detector;
  }
}

/** Ô tìm serial + nút quét bằng camera (Chrome / Edge trên Android hỗ trợ BarcodeDetector; máy khác gõ tay). */
export function ScanBox({ initial }: { initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const go = (value: string) => {
    const v = value.trim().toUpperCase();
    if (v) router.push(`/tech?q=${encodeURIComponent(v)}`);
  };

  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let stop = false;
    void (async () => {
      try {
        if (!window.BarcodeDetector) throw new Error('Trình duyệt này chưa hỗ trợ quét mã — dùng Chrome trên Android, hoặc gõ serial.');
        const detector = new window.BarcodeDetector({ formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code', 'data_matrix', 'upc_a', 'itf'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const found = await detector.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) {
            if (navigator.vibrate) navigator.vibrate(80);
            setScanning(false);
            setQ(found[0].rawValue);
            go(found[0].rawValue);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch (err) {
        setError((err as Error).name === 'NotAllowedError' ? 'Chưa cho phép dùng camera.' : (err as Error).message);
        setScanning(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy lại khi bật / tắt quét
  }, [scanning]);

  return (
    <div className="stack" style={{ gap: 10 }}>
      <form noValidate
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          go(q);
        }}
      >
        <Input size="lg" icon={Search} className="mono" placeholder="Serial máy" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <Button type="button" size="lg" variant="primary" icon={scanning ? X : ScanLine} onClick={() => (setError(null), setScanning(!scanning))}>
          {scanning ? 'Tắt' : 'Quét'}
        </Button>
      </form>
      {error && <Alert tone="warning">{error}</Alert>}
      {scanning && <video ref={video} className="tech__video" muted playsInline />}
    </div>
  );
}
