import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { cx } from './cx';

interface Props {
  /** Nội dung mã — thường là một đường link. */
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

/** Ảnh mã QR sinh offline (không gọi API bên ngoài), vd. link tải app để quét từ màn hình máy tính. */
export function QrImage({ value, size = 200, alt = 'Mã QR', className }: Props) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: size * 2 }).then((url) => !cancelled && setSrc(url));
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  return (
    <div className={cx('vietqr', className)} style={{ width: size, height: size }}>
      {src ? <img src={src} alt={alt} width={size} height={size} /> : <span className="vietqr__error">…</span>}
    </div>
  );
}
