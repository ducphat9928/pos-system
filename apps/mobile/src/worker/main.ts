/**
 * Worker = "main process" của app mobile: mở SQLite (OPFS) và chạy nguyên các hàm main của desktop.
 * Giao diện gọi qua postMessage (src/api.ts); kết quả / lỗi trả về theo id.
 */
import { DatabaseSync, initSqlite, exportDatabaseFile } from './shims/sqlite';
import { getDb, getDeviceId, nowIso, transaction } from '../../../desktop/src/main/db/database';
import { bindShop, boundTenant, openShopFile, resetShopFile, safeTenant } from '../../../desktop/src/main/shop-switch';
import { cashbookSummary, createCashEntry, listCashEntries, removeCashEntry, reviewCashEntry } from '../../../desktop/src/main/repos/cashbook';
import { createCategory, listCategories, listCategoriesWithCounts, removeCategory, renameCategory, reorderCategories } from '../../../desktop/src/main/repos/categories';
import { createCustomer, searchCustomers, updateCustomer } from '../../../desktop/src/main/repos/customers';
import { adjustPoints, findByMemberCode, listMembers, memberSummary, pointHistory } from '../../../desktop/src/main/repos/loyalty';
import { cancelOrder, checkout, confirmPayment, countPendingOrders, getOrder, listOrders, payDraft, salesSummary } from '../../../desktop/src/main/repos/orders';
import {
  addTableItems,
  cancelTableOrder,
  createTables,
  getTableOrder,
  hasOpenOrder,
  listTables,
  markSent,
  moveTable,
  pauseTimer,
  removeTable,
  resumeTimer,
  saveTable,
  startTimer,
  stopTimer,
  tableTimer,
  unsentLines,
  updateTableItem,
} from '../../../desktop/src/main/repos/tables';
import { listRates, removeRate, saveRate } from '../../../desktop/src/main/repos/timing';
import { cancelReservation, checkInReservation, depositForOrder, listReservations, markNoShow, saveReservation, settleDeposit } from '../../../desktop/src/main/repos/reservations';
import type { PayDraftInput, ReservationInput, TableInput, TableItemInput, TableItemUpdate, TimeRateInput } from '@shared/ipc';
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
  assertCanSell,
  beginSale,
  currentUser,
  endSale,
  getBilling,
  getLicenseState,
  login,
  logout,
  posConnection,
  posRequest,
  refreshLicense,
  renew,
  requireFeature,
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
import { reportIncident, supportInfo } from './support';
import { listAttendanceEmployees, myAttendance, punch } from '../../../desktop/src/main/attendance';
import type { MobileApi, WorkerMessage, WorkerRequest } from '../rpc';


/** Sổ ghi file dữ liệu của từng cửa hàng (shop-switch.ts) — database nhỏ riêng vì Worker không có hệ thống file. */
const REGISTRY_DB = '/shops.sqlite3';
/** File dữ liệu của cửa hàng đang mở; '/pos.sqlite3' = file từ bản cũ (trước khi tách theo cửa hàng). */
let dbPath = '/pos.sqlite3';

let registry: DatabaseSync | null = null;

function openShopDatabase(): void {
  if (!registry) {
    registry = new DatabaseSync(REGISTRY_DB);
    registry.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }
  const reg = registry;
  const active = openShopFile({
    read: () => (reg.prepare("SELECT value FROM kv WHERE key = 'registry'").get()?.value as string | undefined) ?? null,
    write: (json) => void reg.prepare("INSERT INTO kv (key, value) VALUES ('registry', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(json),
    legacy: 'pos.sqlite3',
    fileFor: (tenantId) => `pos-${safeTenant(tenantId)}.sqlite3`,
    path: (file) => `/${file}`,
  });
  dbPath = `/${active}`;
  // File từ bản cũ đang đăng nhập: gắn với cửa hàng của license hiện có, hoặc sang file mới nếu không chắc là của cửa hàng này
  const lic = getLicenseState();
  if (lic.status === 'active' && !boundTenant() && bindShop(lic.claims.tenant.id)) openShopDatabase();
}

/**
 * Sau đăng nhập: cửa hàng khác với file đang mở → đổi file rồi tải lại trang (đồng bộ, realtime chạy lại với dữ liệu mới).
 * Trả `true` khi sắp tải lại — đừng đồng bộ nữa (file cũ không được đẩy lên cửa hàng mới).
 */
function switchShopIfNeeded(s: ReturnType<typeof getLicenseState>): boolean {
  if (s.status !== 'active' || !bindShop(s.claims.tenant.id)) return false;
  // Trả kết quả cho màn đăng nhập trước, rồi mới tải lại
  setTimeout(() => post({ type: 'reload' }), 300);
  return true;
}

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
  // Giống ipc.ts của desktop, bỏ phần máy in bếp / ngăn kéo tiền (điện thoại không có)
  tables: {
    list: listTables,
    save: (id: string | null, input: TableInput) => {
      requireFeature('tableMap', 'Gói hiện tại không có sơ đồ bàn');
      return saveTable(id, input);
    },
    createMany: (names: string[], area: string | null) => {
      requireFeature('tableMap', 'Gói hiện tại không có sơ đồ bàn');
      return createTables(names, area);
    },
    remove: removeTable,
    order: getTableOrder,
    addItems: (tableId: string, items: TableItemInput[]) => {
      if (!hasOpenOrder(tableId)) {
        requireFeature('tableMap', 'Gói hiện tại không có sơ đồ bàn');
        assertCanSell();
      }
      return addTableItems(tableId, items);
    },
    updateItem: (itemId: string, patch: TableItemUpdate) => updateTableItem(itemId, patch).detail,
    sendToKitchen: (orderId: string) => {
      const { ids } = unsentLines(orderId);
      markSent(ids);
      return { sent: ids.length, printed: false };
    },
    move: moveTable,
    cancel: (tableId: string, reason?: string | null) => void cancelTableOrder(tableId, reason ?? null),
    pay: (input: PayDraftInput) => {
      // Trừ cọc đặt chỗ (tiền mặt): khách đưa thêm phần còn lại; ghi phiếu chi để sổ quỹ không tính cọc hai lần
      const dep = input.applyDeposit && input.payment.method === 'cash' ? depositForOrder(input.orderId) : null;
      if (!dep) return payDraft(input);
      return transaction(() => {
        const res = payDraft({ ...input, payment: { method: 'cash', received: (input.payment.method === 'cash' ? input.payment.received : 0) + dep.amount } });
        settleDeposit(dep.reservationId, res.order.code);
        return res;
      });
    },
    rates: listRates,
    saveRate: (id: string | null, input: TimeRateInput) => {
      requireFeature('timeBilling', 'Gói hiện tại chưa có tính tiền theo giờ');
      return saveRate(id, input);
    },
    removeRate,
    timer: tableTimer,
    startTimer: (tableId: string) => {
      requireFeature('timeBilling', 'Gói hiện tại chưa có tính tiền theo giờ');
      if (!hasOpenOrder(tableId)) assertCanSell();
      return startTimer(tableId);
    },
    pauseTimer,
    resumeTimer,
    stopTimer,
  },
  attendance: {
    employees: listAttendanceEmployees,
    punch: (employeeId: string, pin: string, lateReason?: string) => punch(employeeId, pin, lateReason),
    mine: (employeeId: string, pin: string) => myAttendance(employeeId, pin),
  },
  support: { info: supportInfo, report: reportIncident },
  reservations: {
    list: listReservations,
    save: (id: string | null, input: ReservationInput) => {
      requireFeature('reservations', 'Gói hiện tại chưa có đặt chỗ / lịch hẹn');
      return saveReservation(id, input);
    },
    checkIn: (id: string) => {
      assertCanSell();
      const s = getLicenseState();
      return checkInReservation(id, s.status === 'active' && s.claims.features.timeBilling === true);
    },
    cancel: (id: string, refund: boolean) => cancelReservation(id, refund === true),
    noShow: markNoShow,
    depositFor: depositForOrder,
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
  sync: {
    status: getSyncStatus,
    now: syncNow,
    reloadFromServer: () => {
      resetShopFile();
      setTimeout(() => post({ type: 'reload' }), 300);
    },
  },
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
      if (switchShopIfNeeded(s)) return s;
      applyUserToStaff();
      pokeSync(); // đăng nhập xong → kéo dữ liệu của shop về ngay
      return s;
    },
    logout,
    user: currentUser,
    zaloLoginUrl,
    zaloRedeem: async (ticket: string, serverUrl?: string) => {
      const s = await zaloRedeem(ticket, serverUrl);
      if (switchShopIfNeeded(s)) return s;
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
    exportDb: () => exportDatabaseFile(dbPath),
    registerPush: async (token: string | null) => {
      await posRequest('POST', '/pos/push-token', { token });
    },
    connection: posConnection,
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
  openShopDatabase();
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
