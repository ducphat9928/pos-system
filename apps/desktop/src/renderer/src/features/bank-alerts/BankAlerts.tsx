import { useEffect, useRef } from 'react';
import { readVnd } from '@pos/shared-types';
import type { BankEventNotice } from '@shared/ipc';
import { formatVnd, useToast } from '@pos/ui';
import { useFeature } from '../../hooks/useLicense';
import { announce } from '../../lib/speech';

/** Câu loa đọc cho từng loại giao dịch. */
export function speechFor(e: BankEventNotice): string {
  const got = `Đã nhận ${readVnd(e.amount)}`;
  if (e.result === 'short' && e.order) return `${got}. Đơn còn thiếu ${readVnd(e.order.order.total - e.order.order.paidAmount)}`;
  return got;
}

/**
 * Lắng nghe tiền vào từ main (webhook ngân hàng của shop): hiện thông báo + đọc loa,
 * báo App làm mới số đơn chờ. Không vẽ gì.
 */
export function BankAlerts({ onOrdersChanged }: { onOrdersChanged: () => void }) {
  const toast = useToast();
  const changedRef = useRef(onOrdersChanged);
  changedRef.current = onOrdersChanged;
  // Loa đọc tiền theo gói (features.tts); thông báo trên màn hình thì gói nào cũng có.
  const tts = useFeature('tts');
  const ttsRef = useRef(tts);
  ttsRef.current = tts;

  useEffect(
    () =>
      window.posEvents.onBankEvent((e) => {
        const amount = `${formatVnd(e.amount)} ₫`;
        if (e.result === 'confirmed' || e.result === 'short') changedRef.current();
        if (!e.fresh) return; // giao dịch cũ lấy bù lúc mở app: đã xử lý đơn, không làm ồn

        const key = e.orderCode ? `order:${e.orderCode}` : undefined;
        if (e.result === 'confirmed') toast.show({ key, tone: 'success', title: `Đã nhận ${amount}`, description: `Đơn ${e.orderCode} đã tự chuyển sang Đã thanh toán` });
        else if (e.result === 'short' && e.order) {
          const { total, paidAmount } = e.order.order;
          toast.show({
            key,
            tone: 'danger',
            title: `Đơn ${e.orderCode} còn thiếu ${formatVnd(total - paidAmount)} ₫`,
            description: `Đã nhận ${formatVnd(paidAmount)} / ${formatVnd(total)} ₫ — đơn vẫn chờ khách chuyển bù`,
            duration: 15_000,
          });
        }
        else toast.show({ tone: 'info', title: `Tiền vào ${amount}`, description: e.description || undefined, duration: 8000 });
        if (ttsRef.current) void announce(speechFor(e));
      }),
    [toast],
  );

  return null;
}
