import { useState } from 'react';
import { Share, X } from 'lucide-react';

/**
 * iPhone / iPad không cài được APK → dùng bản web: Safari → Chia sẻ → "Thêm vào Màn hình chính".
 * Mở từ màn hình chính thì app chạy toàn màn hình, và Safari không tự xoá dữ liệu trên máy sau vài ngày không mở.
 * Chỉ hiện khi đang mở bằng Safari (chưa thêm vào màn hình chính).
 */
const KEY = 'pos.iosHintHidden';

function shouldShow(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!ios || standalone) return false;
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true;
  }
}

export function IosInstallHint() {
  const [show, setShow] = useState(shouldShow);
  if (!show) return null;
  const hide = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* chế độ riêng tư */
    }
  };
  return (
    <div className="m-ios-hint" role="note">
      <Share size={20} />
      <div>
        <b>Cài app lên iPhone:</b> bấm nút <b>Chia sẻ</b> ở thanh dưới Safari → <b>Thêm vào Màn hình chính</b>. Mở app từ biểu tượng đó để dùng toàn màn hình
        và giữ dữ liệu trên máy.
      </div>
      <button type="button" className="m-ios-hint__close" onClick={hide} aria-label="Ẩn hướng dẫn">
        <X size={16} />
      </button>
    </div>
  );
}
