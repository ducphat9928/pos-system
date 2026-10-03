import { useEffect, useState } from 'react';
import type { UpdateState } from '@shared/ipc';

/** Trạng thái tự cập nhật — main đẩy xuống mỗi khi đổi (kiểm, tải, tải xong). */
export function useUpdateState(): [UpdateState | null, (s: UpdateState) => void] {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    void window.pos.update.state().then(setState);
    return window.posEvents.onUpdateState(setState);
  }, []);
  return [state, setState];
}
