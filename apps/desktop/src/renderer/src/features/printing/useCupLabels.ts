import { useCallback, useEffect, useState } from 'react';
import type { ID } from '@pos/shared-types';
import { useToast } from '@pos/ui';
import type { AutoCupLabels } from '@shared/ipc';
import { useShopType } from '../../hooks/useLicense';

/** Tem dán ly: đã bật trên máy này chưa (và loại hình có bán đồ uống) + in tem cả đơn / vài món kèm thông báo. */
export function useCupLabels() {
  const toast = useToast();
  const shopType = useShopType();
  const [enabled, setEnabled] = useState(false);
  const [printingCups, setPrinting] = useState(false);

  useEffect(() => {
    void window.pos.cupLabels.getSettings().then((s) => setEnabled(s.enabled));
  }, []);

  const printCups = useCallback(
    async (orderId: ID, itemIds?: ID[]) => {
      setPrinting(true);
      try {
        const n = await window.pos.cupLabels.printOrder(orderId, itemIds);
        toast.success(`Đã gửi in ${n} tem dán ly`);
      } catch (e) {
        toast.error('Không in được tem dán ly', (e as Error).message);
      } finally {
        setPrinting(false);
      }
    },
    [toast],
  );

  /** Báo kết quả tự in sau thanh toán / gửi bếp (chỉ báo khi lỗi — in được thì im lặng). */
  const reportAuto = useCallback(
    (r: AutoCupLabels | null | undefined) => {
      if (r?.error) toast.error('Không in được tem dán ly', `${r.error} — bấm "In tem ly" để in lại.`);
    },
    [toast],
  );

  // Nail / bán lẻ… không có tem ly kể cả khi máy từng bật (main cũng chặn — đây để ẩn nút ngay khi license đổi loại hình)
  return { cupLabelsEnabled: enabled && shopType.cupLabels, printingCups, printCups, reportAuto };
}
