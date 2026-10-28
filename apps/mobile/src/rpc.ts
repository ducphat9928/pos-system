/**
 * Giao tiếp giao diện ↔ Worker. MobileApi = phần PosApi của desktop app mobile dùng được
 * (cùng kiểu dữ liệu, cùng hàm main) + đăng nhập bằng tài khoản.
 */
import type { LicenseState, PosApi } from '@shared/ipc';
import type { PosUser } from '../../desktop/src/main/license';

export type { PosUser };

export interface MobileApi {
  products: PosApi['products'];
  categories: PosApi['categories'];
  options: PosApi['options'];
  stock: PosApi['stock'];
  customers: PosApi['customers'];
  orders: PosApi['orders'];
  settings: PosApi['settings'];
  cashbook: PosApi['cashbook'];
  sync: PosApi['sync'];
  bank: PosApi['bank'];
  reports: PosApi['reports'];
  returns: PosApi['returns'];
  vouchers: PosApi['vouchers'];
  /** Sơ đồ bàn / ghế + tính giờ — trên điện thoại "Gửi bếp" chỉ đánh dấu đã gửi (không có máy in bếp). */
  tables: Omit<PosApi['tables'], 'getKitchenPrinter' | 'updateKitchenPrinter' | 'printKitchenTest'>;
  reservations: PosApi['reservations'];
  attendance: PosApi['attendance'];
  support: PosApi['support'];
  license: Omit<PosApi['license'], 'activate'> & {
    /** Đăng nhập email + mật khẩu (chủ shop / thu ngân) — tự kích hoạt máy này. */
    login(email: string, password: string, serverUrl?: string): Promise<LicenseState>;
    logout(): Promise<LicenseState>;
    user(): Promise<PosUser | null>;
    /** Đăng nhập Zalo: đường dẫn cấp quyền (quay về returnTo kèm ?zalo_ticket=) và đổi ticket lấy license. */
    zaloLoginUrl(returnTo: string, serverUrl?: string): Promise<string>;
    zaloRedeem(ticket: string, serverUrl?: string): Promise<LicenseState>;
    zaloLinkUrl(returnTo: string): Promise<string>;
    zaloLinkStatus(): Promise<{ linked: boolean; name?: string | null }>;
    zaloUnlink(): Promise<void>;
  };
  app: {
    info(): Promise<{ version: string; deviceId: string }>;
    /** Xuất nguyên file SQLite (sao lưu). */
    exportDb(): Promise<Uint8Array>;
    /** Token Firebase của máy (bản APK) → máy chủ đánh thức máy đọc loa báo tiền khi app chạy nền. */
    registerPush(token: string | null): Promise<void>;
    /** Máy chủ + license của máy — phần Java tự gửi thông báo ngân hàng khi app chạy nền. null = chưa đăng nhập. */
    connection(): Promise<{ serverUrl: string; token: string; deviceId: string } | null>;
  };
}

export const MOBILE_CHANNELS: { [G in keyof MobileApi]: (keyof MobileApi[G])[] } = {
  products: ['list', 'get', 'create', 'update', 'remove', 'setImage'],
  categories: ['list', 'create', 'listWithCounts', 'rename', 'remove', 'reorder'],
  options: ['list', 'save', 'remove', 'reorder'],
  stock: ['receive', 'listSerials', 'findSerial', 'history', 'listBatches', 'expiringBatches', 'lowStock'],
  customers: ['search', 'create', 'update', 'list', 'member', 'findByMemberCode', 'pointHistory', 'adjustPoints'],
  orders: ['checkout', 'get', 'list', 'countPending', 'summary', 'confirmPayment', 'cancel'],
  settings: ['get', 'update'],
  cashbook: ['list', 'create', 'remove', 'review', 'summary'],
  sync: ['status', 'now'],
  bank: ['status', 'poke'],
  reports: ['sales', 'day'],
  returns: ['returnable', 'list', 'create'],
  vouchers: ['list', 'save', 'issue', 'remove', 'check'],
  tables: ['list', 'save', 'createMany', 'remove', 'order', 'addItems', 'updateItem', 'sendToKitchen', 'move', 'cancel', 'pay', 'rates', 'saveRate', 'removeRate', 'timer', 'startTimer', 'pauseTimer', 'resumeTimer', 'stopTimer'],
  reservations: ['list', 'save', 'checkIn', 'cancel', 'noShow', 'depositFor'],
  attendance: ['employees', 'punch', 'mine'],
  support: ['info', 'report'],
  license: ['get', 'login', 'logout', 'user', 'zaloLoginUrl', 'zaloRedeem', 'zaloLinkUrl', 'zaloLinkStatus', 'zaloUnlink', 'refresh', 'billing', 'renew', 'applyUnlock', 'useSoftLockToday', 'beginSale', 'endSale'],
  app: ['info', 'exportDb', 'registerPush', 'connection'],
};

export type WorkerRequest = { id: number; group: string; fn: string; args: unknown[] };

export type WorkerMessage =
  | { type: 'ready' }
  /** Vừa đăng nhập cửa hàng khác → đã đổi file dữ liệu, tải lại trang để mở file đó. */
  | { type: 'reload' }
  | { type: 'fatal'; error: string }
  | { type: 'result'; id: number; ok: true; data: unknown }
  | { type: 'result'; id: number; ok: false; error: string }
  | { type: 'event'; channel: string; payload?: unknown };
