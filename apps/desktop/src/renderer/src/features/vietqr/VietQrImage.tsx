import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { buildVietQr, type VietQrInput } from '@pos/shared-types';
import { cx } from '@pos/ui';
import './vietqr.css';

interface Props extends VietQrInput {
  size?: number;
  className?: string;
}

/** Ảnh mã VietQR sinh offline (không gọi API bên ngoài). */
export function VietQrImage({ bankBin, accountNo, amount, description, size = 280, className }: Props) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const payload = buildVietQr({ bankBin, accountNo, amount, description });
      void QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: size * 2 }).then(
        (url) => !cancelled && (setSrc(url), setError(null)),
      );
    } catch (e) {
      setSrc(null);
      setError((e as Error).message);
    }
    return () => {
      cancelled = true;
    };
  }, [bankBin, accountNo, amount, description, size]);

  return (
    <div className={cx('vietqr', className)} style={{ width: size, height: size }}>
      {src ? <img src={src} alt="Mã VietQR" width={size} height={size} /> : <span className="vietqr__error">{error ?? '…'}</span>}
    </div>
  );
}
