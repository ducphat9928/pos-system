import { isTempSerial } from '@pos/shared-types';

/**
 * Serial máy; máy nhập theo số lượng mang mã tạm KSN-… → hiện "Chưa có serial" kèm mã tạm (vẫn tra cứu được).
 * Không dùng hook — dùng được cả trong Server Component.
 */
export function SerialText({ serial }: { serial: string }) {
  if (!isTempSerial(serial)) return <>{serial}</>;
  return (
    <span className="serial-temp" title="Máy nhập theo số lượng — bấm Sửa serial để điền serial thật">
      <span className="serial-temp__tag">Chưa có serial</span> {serial}
    </span>
  );
}
