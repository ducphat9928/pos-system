import { useEffect, useState, type ReactNode } from 'react';
import { Download, X } from 'lucide-react';
import { Button, useToast } from '@pos/ui';
import { AppUpdater, isNative } from '../native';

/**
 * Bản APK tự kiểm bản mới: đọc <máy chủ>/updates/android/latest.json (scripts/publish-apk.mjs) lúc mở app + mỗi 6 giờ.
 * - Có bản mới → thanh nhắc "Tải về" (đóng được, nhắc lại lần mở sau).
 * - Bản đang dùng thấp hơn minVersion → chặn màn hình tới khi cập nhật (backend đã đổi, bản cũ không chạy đúng nữa).
 * Mất mạng / máy chủ chưa phát hành → im lặng, không chặn. Bản web (PWA) tự lấy bản mới qua service worker, không cần.
 */
interface ApkRelease {
  version: string;
  minVersion: string;
  file: string;
}

const CHECK_EVERY_MS = 6 * 60 * 60_000;

/** So sánh phiên bản dạng 1.2.3: âm nếu a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

interface Update {
  version: string;
  url: string;
  required: boolean;
}

/** Bản APK mới nhất trên máy chủ (null nếu chưa phát hành). Dùng chung với thẻ tải APK của bản web (AndroidApkHint). */
export async function latestApk(serverUrl: string): Promise<(ApkRelease & { url: string }) | null> {
  const base = `${serverUrl.replace(/\/+$/, '')}/updates/android/`;
  const res = await fetch(`${base}latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const r = (await res.json()) as ApkRelease;
  if (!r.version || !r.file) return null;
  return { ...r, url: base + encodeURIComponent(r.file) };
}

async function checkUpdate(serverUrl: string): Promise<Update | null> {
  const r = await latestApk(serverUrl);
  if (!r || compareVersions(r.version, __APP_VERSION__) <= 0) return null;
  return { version: r.version, url: r.url, required: compareVersions(__APP_VERSION__, r.minVersion ?? '0.0.0') < 0 };
}

export function ApkUpdateGate({ serverUrl, children }: { serverUrl: string; children: ReactNode }) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!isNative || !serverUrl) return;
    const run = () => void checkUpdate(serverUrl).then(setUpdate, () => undefined);
    run();
    const t = setInterval(run, CHECK_EVERY_MS);
    return () => clearInterval(t);
  }, [serverUrl]);

  const download = () => void AppUpdater.openUrl({ url: update!.url }).catch((err: Error) => toast.error(err.message));

  if (update?.required) {
    return (
      <div className="m-center">
        <Download size={40} className="m-update__icon" />
        <h2>Cần cập nhật app</h2>
        <p className="m-muted">
          Bản đang dùng ({__APP_VERSION__}) đã cũ, không còn chạy đúng với máy chủ. Tải bản {update.version} để bán hàng tiếp — dữ liệu trên máy được giữ
          nguyên.
        </p>
        <Button variant="primary" size="lg" icon={Download} onClick={download}>
          Tải bản mới
        </Button>
        <p className="m-muted m-small">Tải xong, mở file vừa tải và bấm “Cài đặt”. Lần đầu Android có thể hỏi cho phép cài ứng dụng từ trình duyệt.</p>
      </div>
    );
  }
  return (
    <>
      {update && !dismissed && (
        <div className="m-update" role="status">
          <span>Có bản mới {update.version}</span>
          <Button size="sm" variant="primary" icon={Download} onClick={download}>
            Tải về
          </Button>
          <Button size="sm" variant="ghost" icon={X} onClick={() => setDismissed(true)} aria-label="Để sau" />
        </div>
      )}
      {children}
    </>
  );
}
