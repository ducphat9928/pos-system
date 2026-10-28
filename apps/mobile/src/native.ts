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

export interface PosPushStatus {
  /** Bản APK có google-services.json (Firebase chạy được). */
  firebase: boolean;
  /** Đã được bỏ tối ưu pin. */
  ignoringBattery: boolean;
  manufacturer: string;
}

/** Loa báo tiền khi app chạy nền (PosPushPlugin.java). */
export const PosPush = registerPlugin<{
  getToken(): Promise<{ token: string | null; reason?: string }>;
  setVoice(opts: { enabled: boolean; volume: number }): Promise<void>;
  testVoice(opts: { clips: string[] }): Promise<{ ok: boolean }>;
  status(): Promise<PosPushStatus>;
  openBatterySettings(): Promise<void>;
  openAutostartSettings(): Promise<{ opened: 'autostart' | 'details' }>;
}>('PosPush');

export interface BankNotifyStatus {
  /** Đã cấp quyền "Truy cập thông báo" cho app. */
  permission: boolean;
  enabled: boolean;
  /** Máy có cài app MB Bank. */
  bankAppInstalled: boolean;
  /** Số thông báo chờ gửi lên máy chủ (mất mạng). */
  queued: number;
  lastSentAt: number | null;
  /** not_selected = shop không chọn nguồn này; offline; http_401… */
  lastError: string | null;
}

/** Nhận tiền từ thông báo app MB Bank trên máy này (BankNotifyPlugin.java). */
export const BankNotify = registerPlugin<{
  configure(opts: { enabled: boolean; serverUrl: string | null; token: string | null; deviceId: string | null }): Promise<void>;
  status(): Promise<BankNotifyStatus>;
  openPermissionSettings(): Promise<void>;
  flush(): Promise<void>;
}>('BankNotify');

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
