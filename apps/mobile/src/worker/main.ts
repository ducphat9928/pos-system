/**
 * Worker = "main process" của app mobile: mở SQLite (OPFS) và chạy nguyên các hàm main của desktop.
 * Giao diện gọi qua postMessage (src/api.ts); kết quả / lỗi trả về theo id.
 */
import { initSqlite, exportDatabaseFile } from './shims/sqlite';
import { getDb, getDeviceId, nowIso, openDatabase } from '../../../desktop/src/main/db/database';
import { cashbookSummary, createCashEntry, listCashEntries, removeCashEntry, reviewCashEntry } from '../../../desktop/src/main/repos/cashbook';
import { createCategory, listCategories, listCategoriesWithCounts, removeCategory, renameCategory, reorderCategories } from '../../../desktop/src/main/repos/categories';
import { createCustomer, searchCustomers, updateCustomer } from '../../../desktop/src/main/repos/customers';
import { adjustPoints, findByMemberCode, listMembers, memberSummary, pointHistory } from '../../../desktop/src/main/repos/loyalty';
import { cancelOrder, checkout, confirmPayment, countPendingOrders, getOrder, listOrders, salesSummary } from '../../../desktop/src/main/repos/orders';
import { getSettings, updateSettings } from '../../../desktop/src/main/repos/settings';
import { listOptionGroups, removeOptionGroup, reorderOptionGroups, saveOptionGroup } from '../../../desktop/src/main/repos/option-groups';
import { checkVoucher, issueVouchers, listVouchers, removeVoucher, saveVoucher } from '../../../desktop/src/main/repos/vouchers';
import { listBatches, listExpiringBatches } from '../../../desktop/src/main/repos/batches';
import { dayReport, salesReport } from '../../../desktop/src/main/repos/reports';
import { createReturn, listReturns, returnableItems } from '../../../desktop/src/main/repos/returns';
import { createProduct, getProduct, listProducts, removeProduct, updateProduct } from '../../../desktop/src/main/repos/products';
import { receiveStock } from '../../../desktop/src/main/repos/receiving';
import { countStock } from '../../../desktop/src/main/repos/stock-count';
import { findSerial, listLowStock, listSerials, listStockHistory } from '../../../desktop/src/main/repos/stock';
import { ensureDefaultStaff } from '../../../desktop/src/main/repos/staff';
import {
  applyUnlock,
  beginSale,
  currentUser,
  endSale,
  getBilling,
  getLicenseState,
  login,
  logout,
  posRequest,
  refreshLicense,
  renew,
  startLicenseAutoRefresh,
  useSoftLockToday,
  zaloLinkStatus,
  zaloLinkUrl,
  zaloLoginUrl,
  zaloRedeem,
  zaloUnlink,
} from '../../../desktop/src/main/license';
import { getSyncStatus, pokeSync, startSync, syncNow } from '../../../desktop/src/main/sync';
import { getBankFeedStatus, pokeBankFeed, startBankFeed } from '../../../desktop/src/main/bank-feed';
import { startRealtime } from '../../../desktop/src/main/realtime';
import { setProductImage } from './product-images';
import type { MobileApi, WorkerMessage, WorkerRequest } from '../rpc';


const DB_PATH = '/pos.sqlite3';

type Handlers = {
  [G in keyof MobileApi]: {
    [F in keyof MobileApi[G]]: MobileApi[G][F] extends (...args: infer A) => Promise<infer R> ? (...args: A) => R | Promise<R> : never;
  };
};

const handlers: Handlers = {
  products: {
    list: listProducts,
    get: getProduct,
    create: createProduct,
    update: updateProduct,
    remove: removeProduct,
    setImage: (id: string, webp: Uint8Array | null) => setProductImage(id, webp),
  },
  categories: {
    list: listCategories,
    create: createCategory,
    listWithCounts: listCategoriesWithCounts,
    rename: renameCategory,
    remove: removeCategory,
    reorder: reorderCategories,
  },
  options: {
    list: listOptionGroups,
    save: saveOptionGroup,
    remove: removeOptionGroup,
    reorder: reorderOptionGroups,
  },
  vouchers: {
    list: listVouchers,
    save: saveVoucher,
    issue: issueVouchers,
    remove: removeVoucher,
    check: (code: string, customerId: string | null, subtotal: number) => checkVoucher(code, customerId, subtotal),
  },
  stock: {
    receive: receiveStock,
    count: countStock,
    listSerials,
    findSerial,
    history: listStockHistory,
    listBatches: (productId: string) => listBatches(productId),
    expiringBatches: (days?: number) => listExpiringBatches(days),
    lowStock: listLowStock,
  },
  customers: {
    search: searchCustomers,
    create: createCustomer,
    update: updateCustomer,
    list: listMembers,
    member: memberSummary,
    findByMemberCode,
    pointHistory: (id: string) => pointHistory(id),
    adjustPoints,
  },
  orders: {
    checkout,
    get: getOrder,
    list: listOrders,
    countPending: countPendingOrders,
    summary: salesSummary,
    confirmPayment,
    cancel: cancelOrder,
  },
  settings: { get: getSettings, update: updateSettings },
  cashbook: { list: listCashEntries, create: createCashEntry, remove: removeCashEntry, review: reviewCashEntry, summary: cashbookSummary },
  sync: { status: getSyncStatus, now: syncNow },
  bank: { status: getBankFeedStatus, poke: pokeBankFeed },
  reports: { sales: (from: string, to: string) => salesReport(from, to), day: (date: string) => dayReport(date) },
  returns: {
    returnable: (orderId: string) => returnableItems(orderId),
    list: (orderId: string) => listReturns(orderId),
    create: createReturn,
  },
  license: {
    get: getLicenseState,
    login: async (email: string, password: string, serverUrl?: string) => {
      const s = await login(email, password, serverUrl);
      applyUserToStaff();
      pokeSync(); // đăng nhập xong → kéo dữ liệu của shop về ngay
      return s;
    },
    logout,
    user: currentUser,
    zaloLoginUrl,
    zaloRedeem: async (ticket: string, serverUrl?: string) => {
      const s = await zaloRedeem(ticket, serverUrl);
      applyUserToStaff();
      pokeSync();
      return s;
    },
    zaloLinkUrl,
    zaloLinkStatus,
    zaloUnlink,
    refresh: refreshLicense,
    billing: getBilling,
    renew,
    applyUnlock,
    useSoftLockToday,
    beginSale,
    endSale,
  },
  app: {
    info: () => ({ version: __APP_VERSION__, deviceId: getDeviceId() }),
    exportDb: () => exportDatabaseFile(DB_PATH),
    registerPush: async (token: string | null) => {
      await posRequest('POST', '/pos/push-token', { token });
    },
  },
};

/**
 * Đơn ghi theo nhân viên mặc định của máy (repos/staff.ts). Máy đăng nhập bằng tài khoản → đặt tên/vai trò
 * nhân viên đó theo người đăng nhập, để bill và báo cáo hiện đúng thu ngân (bản ghi staff đồng bộ như thường).
 */
function applyUserToStaff(): void {
  const user = currentUser();
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'default_staff_id'").get() as { value: string } | undefined;
  if (!user || !row) return;
  getDb()
    .prepare('UPDATE staff SET name = ?, role = ?, updated_at = ?, version = version + 1, device_id = ?, dirty = 1 WHERE id = ? AND (name <> ? OR role <> ?)')
    .run(user.name, user.role, nowIso(), getDeviceId(), row.value, user.name, user.role);
}

const post = (m: WorkerMessage) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);

const ready = (async () => {
  await initSqlite();
  openDatabase(DB_PATH);
  ensureDefaultStaff();
  applyUserToStaff();
  startLicenseAutoRefresh();
  startBankFeed();
  startRealtime();
  startSync();
})();

ready.then(
  () => post({ type: 'ready' }),
  (err: unknown) => post({ type: 'fatal', error: err instanceof Error ? err.message : String(err) }),
);

self.addEventListener('message', (ev: MessageEvent<WorkerRequest>) => {
  const { id, group, fn, args } = ev.data;
  void ready
    .then(async () => {
      const handler = (handlers as unknown as Record<string, Record<string, ((...a: unknown[]) => unknown) | undefined>>)[group]?.[fn];
      if (!handler) throw new Error(`Không có hàm ${group}.${fn}`);
      post({ type: 'result', id, ok: true, data: await handler(...args) });
    })
    .catch((err: unknown) => {
      console.error(`[worker] ${group}.${fn} lỗi`, err);
      post({ type: 'result', id, ok: false, error: err instanceof Error ? err.message : String(err) });
    });
});
