import { useCallback, useState } from 'react';
import type { ID } from '@pos/shared-types';
import { useToast } from '../../ui';

/** In hoá đơn kèm thông báo kết quả; `printing` để hiện trạng thái đang in trên nút. */
export function usePrinter() {
  const toast = useToast();
  const [printing, setPrinting] = useState(false);

  const printOrder = useCallback(
    async (orderId: ID, opts?: { cash?: { received: number; change: number }; reprint?: boolean }) => {
      setPrinting(true);
      try {
        await window.pos.printer.printOrder(orderId, opts);
        toast.success('Đã gửi lệnh in hoá đơn');
        return true;
      } catch (e) {
        toast.error('Không in được hoá đơn', (e as Error).message);
        return false;
      } finally {
        setPrinting(false);
      }
    },
    [toast],
  );

  return { printing, printOrder };
}
