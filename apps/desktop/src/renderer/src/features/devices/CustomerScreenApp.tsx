import { useEffect, useState } from 'react';
import type { DisplayState } from '@pos/shared-types';
import { CustomerDisplay } from '@pos/ui';

/**
 * Cửa sổ màn hình khách (màn hình thứ 2 của máy POS, mở bằng ?display=customer).
 * Không đọc loa — máy POS đã đọc "Đã nhận … đồng" (BankAlerts), tránh đọc 2 lần.
 */
export function CustomerScreenApp() {
  const [state, setState] = useState<DisplayState | null>(null);

  useEffect(() => {
    void window.pos.devices.current().then((s) => s && setState(s));
    return window.posEvents.onDisplayState(setState);
  }, []);

  return <CustomerDisplay state={state} />;
}
