import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { isNative } from '../native';
import { latestApk } from './ApkUpdate';

/**
 * Đang mở bản web (/app/) trên điện thoại Android → mời tải bản APK: in Bluetooth thẳng, loa báo tiền khi tắt màn hình.
 * Bản APK không hiện; máy chủ chưa phát hành APK / mất mạng → không hiện. Ẩn rồi thì nhớ trên máy.
 */
const KEY = 'pos.apkHintHidden';

function shouldShow(): boolean {
  if (isNative || !/Android/i.test(navigator.userAgent)) return false;
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true;
  }
}

export function AndroidApkHint({ serverUrl }: { serverUrl: string }) {
  const [show, setShow] = useState(shouldShow);
  const [apk, setApk] = useState<{ version: string; url: string } | null>(null);

  useEffect(() => {
    if (!show || !serverUrl) return;
    void latestApk(serverUrl).then(setApk, () => undefined);
  }, [show, serverUrl]);

  if (!show || !apk) return null;
  const hide = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* chế độ riêng tư */
    }
  };
  // Cùng khung với hướng dẫn cài lên iPhone (IosInstallHint)
  return (
    <div className="m-ios-hint" role="note">
      <Download size={20} />
      <div>
        <b>Cài app Android:</b> bản cài in hoá đơn thẳng qua Bluetooth và đọc loa báo tiền cả khi tắt màn hình.{' '}
        <a href={apk.url} download>
          Tải APK (bản {apk.version})
        </a>
        , mở file vừa tải và cho phép cài từ nguồn này.
      </div>
      <button type="button" className="m-ios-hint__close" onClick={hide} aria-label="Ẩn gợi ý">
        <X size={16} />
      </button>
    </div>
  );
}
