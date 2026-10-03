import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@pos/ui';
import type { LicenseState } from '@shared/ipc';
import { pos, posEvents, workerReady } from './api';
import { HomeScreen } from './screens/HomeScreen';
import { LoginScreen } from './screens/LoginScreen';

/** Trình duyệt thiếu thứ app cần (OPFS, Worker module) → báo rõ thay vì màn trắng. */
function unsupportedReason(): string | null {
  if (!window.isSecureContext) return 'App cần mở bằng địa chỉ https:// để lưu dữ liệu trên máy.';
  if (!('storage' in navigator) || typeof navigator.storage.getDirectory !== 'function') {
    return 'Trình duyệt này chưa hỗ trợ lưu dữ liệu ngoại tuyến. Hãy dùng Chrome (Android) hoặc Safari 16.4+ (iPhone).';
  }
  return null;
}

export function App() {
  const [fatal, setFatal] = useState<string | null>(unsupportedReason);
  const [license, setLicense] = useState<LicenseState | null>(null);

  const reload = useCallback(async () => setLicense(await pos.license.get()), []);

  useEffect(() => {
    if (fatal) return;
    workerReady.then(
      () => {
        void reload();
        // Xin trình duyệt giữ dữ liệu, không tự xoá khi máy đầy bộ nhớ
        void navigator.storage.persist?.().catch(() => undefined);
      },
      (err: Error) => setFatal(err.message),
    );
    return posEvents.onLicenseChanged(() => void reload());
  }, [fatal, reload]);

  if (fatal) {
    return (
      <div className="m-center">
        <Alert>{fatal}</Alert>
        <Button variant="secondary" onClick={() => location.reload()}>
          Tải lại
        </Button>
      </div>
    );
  }
  if (!license) return <div className="m-center m-muted">Đang mở dữ liệu…</div>;
  if (license.status !== 'active') return <LoginScreen license={license} onDone={setLicense} />;
  return <HomeScreen license={license} onChange={setLicense} />;
}
