/**
 * Phần chỉ có khi chạy trong bản APK (Capacitor, bước M4): plugin in Bluetooth ESC/POS, mở link tải bản mới
 * (android/app/src/main/java/vn/poslinhkien/banhang/BtPrinterPlugin.java, AppUpdaterPlugin.java).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

export interface BtPrinterInfo {
  name: string;
  address: string;
  /** Máy in gắn sẵn của máy POS Sunmi. */
  inner: boolean;
}

interface BtPrinterPlugin {
  list(): Promise<{ printers: BtPrinterInfo[] }>;
  print(opts: { address: string; data: string }): Promise<void>;
}

export const BtPrinter = registerPlugin<BtPrinterPlugin>('BtPrinter');

/** Mở link bằng trình duyệt của máy (tải APK mới). */
export const AppUpdater = registerPlugin<{ openUrl(opts: { url: string }): Promise<void> }>('AppUpdater');

const KEY = 'pos.btPrinter';

/** Máy in đã chọn trên máy này (null = in bằng lệnh in của Android). */
export function savedPrinter(): BtPrinterInfo | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as BtPrinterInfo) : null;
  } catch {
    return null;
  }
}

export function savePrinter(p: BtPrinterInfo | null): void {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    /* chế độ riêng tư */
  }
}
