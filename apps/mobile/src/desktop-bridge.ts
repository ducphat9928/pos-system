/**
 * Component dùng lại từ desktop (form sản phẩm, sơ đồ bàn, khách hàng…) gọi window.pos / window.posEvents như trong
 * Electron. Ở đây trỏ về Worker (nhóm có trong MOBILE_CHANNELS); vài nhóm phần cứng của máy tính tiền được thay
 * bằng bản điện thoại: in hoá đơn qua máy in Bluetooth / hộp in của trình duyệt, còn tem ly, QR gọi món, màn hình
 * khách thì coi như tắt. Hàm khác không có trên điện thoại → báo lỗi rõ ràng thay vì treo.
 */
import type { ID } from '@pos/shared-types';
import type { PrinterSettings, QrFeedState } from '@shared/ipc';
import { pos, posEvents } from './api';
import { printReceipt } from './print';

const notOnPhone = () => Promise.reject(new Error('Chức năng này chỉ có trên máy tính tiền'));

const local: Record<string, Record<string, (...args: never[]) => Promise<unknown>>> = {
  printer: {
    // Máy in của điện thoại cài ở tab Thêm; không tự in sau thanh toán (người bán bấm In ở màn thanh toán xong)
    getSettings: async (): Promise<Partial<PrinterSettings>> => ({ autoPrint: false, paperWidth: 80, copies: 1, receiptQr: 'unpaid' }),
    printOrder: async (orderId: ID, opts?: { cash?: { received: number; change: number }; reprint?: boolean }) => {
      const [detail, settings] = await Promise.all([pos.orders.get(orderId), pos.settings.get()]);
      if (!detail) throw new Error('Không tìm thấy đơn');
      await printReceipt(detail, settings, opts ?? {});
    },
  },
  cupLabels: {
    getSettings: async () => ({ enabled: false }),
    printOrder: async () => 0,
  },
  qr: {
    state: async (): Promise<QrFeedState> => ({ allowed: false, requests: [], lastError: null }),
  },
  devices: {
    push: async () => undefined,
  },
};

window.pos = new Proxy(pos as unknown as Record<string, unknown>, {
  get(target, group: string) {
    const remote = target[group] as Record<string, unknown> | undefined;
    const mine = local[group];
    if (!remote && !mine) return new Proxy({}, { get: () => notOnPhone });
    return new Proxy({}, { get: (_, fn: string) => mine?.[fn] ?? remote?.[fn] ?? notOnPhone });
  },
}) as unknown as Window['pos'];

window.posEvents = { ...posEvents, onUpdateState: () => () => undefined, onQrRequests: () => () => undefined } as unknown as Window['posEvents'];
