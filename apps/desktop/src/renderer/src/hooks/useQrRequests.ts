import { useEffect, useState } from 'react';
import type { QrFeedState } from '@shared/ipc';

const EMPTY: QrFeedState = { allowed: null, requests: [], lastError: null };

/** Yêu cầu gọi món QR đang chờ (main đẩy xuống mỗi khi danh sách đổi). */
export function useQrRequests(enabled: boolean): QrFeedState {
  const [state, setState] = useState<QrFeedState>(EMPTY);
  useEffect(() => {
    if (!enabled) return setState(EMPTY);
    void window.pos.qr.state().then(setState);
    return window.posEvents.onQrRequests(setState);
  }, [enabled]);
  return state;
}
