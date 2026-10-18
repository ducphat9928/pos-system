import { app, ipcMain } from 'electron';
import type { DisplayState } from '@pos/shared-types';
import {
  closeCustomerScreen,
  currentDisplay,
  getDeviceSettings,
  listDisplayDevices,
  listScreens,
  openCashDrawer,
  openCustomerScreen,
  openDrawerAfterCash,
  pairDisplay,
  pushDisplay,
  removeDisplayDevice,
  renameDisplayDevice,
  updateDeviceSettings,
} from './devices';
import { IPC_CHANNELS, type CheckoutInput, type IpcResult, type PayDraftInput, type PosApi, type ReportFilter, type TableInput, type TableItemInput, type TableItemUpdate, type TimeRateInput, type ReservationInput } from '@shared/ipc';
import { getDeviceId, transaction } from './db/database';
import { cashbookSummary, createCashEntry, listCashEntries, removeCashEntry, reviewCashEntry } from './repos/cashbook';
import { createCategory, listCategories, listCategoriesWithCounts, removeCategory, renameCategory, reorderCategories } from './repos/categories';
import { listOptionGroups, removeOptionGroup, reorderOptionGroups, saveOptionGroup } from './repos/option-groups';
import { createCustomer, searchCustomers, updateCustomer } from './repos/customers';
import { adjustPoints, findByMemberCode, listMembers, memberSummary, pointHistory } from './repos/loyalty';
import { checkVoucher, issueVouchers, listVouchers, removeVoucher, saveVoucher } from './repos/vouchers';
import { cancelOrder, checkout, confirmPayment, countPendingOrders, getOrder, listOrders, payDraft, salesSummary } from './repos/orders';
import {
  addTableItems,
  cancelTableOrder,
  createTables,
  getTableOrder,
  hasOpenOrder,
  listTables,
  moveTable,
  removeTable,
  saveTable,
  pauseTimer,
  resumeTimer,
  startTimer,
  stopTimer,
  tableTimer,
  unsentLines,
  updateTableItem,
} from './repos/tables';
import { listRates, removeRate, saveRate } from './repos/timing';
import { cancelReservation, checkInReservation, depositForOrder, listReservations, markNoShow, saveReservation, settleDeposit } from './repos/reservations';
import { getKitchenPrinter, printKitchenTest, printKitchenTicket, sendToKitchen, updateKitchenPrinter } from './kitchen';
import { acceptQr, getQrState, getTableQr, printTableQrs, refreshQr, rejectQr } from './qr-orders';
import { getSettings, updateSettings } from './repos/settings';
import { backupDatabase, exportExcel, showInFolder } from './exporting';
import {
  activate,
  applyUnlock,
  assertCanSell,
  beginSale,
  currentUser,
  endSale,
  getBilling,
  getLicenseState,
  login,
  logout,
  refreshLicense,
  renew,
  requireFeature,
  useSoftLockToday,
} from './license';
import { checkForUpdates, getUpdateState, installUpdateNow } from './updater';
import { bindShop, resetShopFile } from './shop-db';
import { listBatches, listExpiringBatches } from './repos/batches';
import { setProductImage } from './product-images';
import { dayReport, salesReport } from './repos/reports';
import { getLabelSettings, previewLabels, printLabels, updateLabelSettings } from './labels';
import { listAttendanceEmployees, myAttendance, punch } from './attendance';
import { reportIncident, supportInfo } from './support';
import { autoPrintCupLabels, getCupLabelSettings, previewCupLabels, printCupLabelTest, printOrderCupLabels, updateCupLabelSettings } from './cup-labels';
import { createReturn, listReturns, returnableItems } from './repos/returns';
import { backupNow, exportLogs, getAutoBackupStatus, openBackupFolder } from './ops';
import { getBankFeedStatus, pokeBankFeed } from './bank-feed';
import { getSyncStatus, syncNow } from './sync';
import { getPrinterSettings, listPrinters, printMemberCard, printOrder, printTest, printVouchers, updatePrinterSettings } from './printing';
import { createProduct, getProduct, listProducts, removeProduct, updateProduct } from './repos/products';
import { receiveStock } from './repos/receiving';
import { countStock } from './repos/stock-count';
import { findSerial, listLowStock, listSerials, listStockHistory } from './repos/stock';

/** Bỏ Promise ở kiểu trả về: hàm main chạy đồng bộ (node:sqlite là sync). */
type Handlers = {
  [G in keyof PosApi]: {
    [F in keyof PosApi[G]]: PosApi[G][F] extends (...args: infer A) => Promise<infer R>
      ? (...args: A) => R | Promise<R>
      : never;
  };
};

/** Vừa đăng nhập cửa hàng khác với file dữ liệu đang mở → chuyển sang file của cửa hàng đó (shop-db.ts) và mở lại app. */
function switchShopIfNeeded(s: ReturnType<typeof getLicenseState>): ReturnType<typeof getLicenseState> {
  if (s.status === 'active' && bindShop(s.claims.tenant.id)) {
    // Trả kết quả cho màn đăng nhập trước; khởi động lại để đồng bộ, realtime, bộ đệm chạy lại với dữ liệu mới.
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 300);
  }
  return s;
}

export function registerIpc(dbPath: string): void {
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
      // Thu tiền mặt xong → tự mở két (nếu bật trong Thiết bị quầy)
      checkout: async (input: CheckoutInput) => {
        const r = checkout(input);
        openDrawerAfterCash(r.payments.filter((p) => p.status === 'confirmed').map((p) => p.method));
        // Cafe / trà sữa: tự in tem dán ly (nếu bật) — lỗi máy in tem chỉ báo, đơn vẫn thành công
        return { ...r, cupLabels: await autoPrintCupLabels('checkout', r.order.id) };
      },
      get: getOrder,
      list: listOrders,
      countPending: countPendingOrders,
      summary: salesSummary,
      confirmPayment,
      cancel: cancelOrder,
    },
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
    qr: {
      state: getQrState,
      refresh: refreshQr,
      tableQr: (tableId: string, regenerate?: boolean) => getTableQr(tableId, regenerate === true),
      printTables: (tableIds: string[]) => printTableQrs(tableIds),
      accept: (id: number) => acceptQr(id),
      reject: (id: number, reason?: string | null) => rejectQr(id, reason ?? null),
    },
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
        // Bàn trống = mở đơn mới → kiểm gói như bắt đầu đơn ở quầy; bàn đang phục vụ thì luôn cho gọi thêm
        if (!hasOpenOrder(tableId)) {
          requireFeature('tableMap', 'Gói hiện tại không có sơ đồ bàn');
          assertCanSell();
        }
        return addTableItems(tableId, items);
      },
      updateItem: async (itemId: string, patch: TableItemUpdate) => {
        const { detail, cancelled } = updateTableItem(itemId, patch);
        if (cancelled.length) {
          const code = detail?.order.code ?? '';
          await printKitchenTicket({ kind: 'cancel', tableName: detail?.tableName ?? null, orderCode: code, lines: cancelled }).catch((e: Error) =>
            console.warn('[kitchen] không in được phiếu huỷ', e.message),
          );
        }
        return detail;
      },
      sendToKitchen: async (orderId: string) => {
        const { ids } = unsentLines(orderId);
        const r = await sendToKitchen(orderId);
        // Món vừa gửi bếp → tem dán ly (nếu bật)
        return r.sent ? { ...r, cupLabels: await autoPrintCupLabels('kitchen', orderId, ids) } : r;
      },
      move: moveTable,
      cancel: async (tableId: string, reason?: string | null) => {
        const r = cancelTableOrder(tableId, reason ?? null);
        await printKitchenTicket({ kind: 'cancel', tableName: r.tableName, orderCode: r.code, lines: r.cancelled }).catch((e: Error) =>
          console.warn('[kitchen] không in được phiếu huỷ', e.message),
        );
      },
      pay: (input: PayDraftInput) => {
        // Trừ cọc đặt chỗ (tiền mặt): khách đưa thêm phần còn lại; ghi phiếu chi để sổ quỹ không tính cọc hai lần
        const dep = input.applyDeposit && input.payment.method === 'cash' ? depositForOrder(input.orderId) : null;
        const r = dep
          ? transaction(() => {
              const res = payDraft({ ...input, payment: { method: 'cash', received: (input.payment.method === 'cash' ? input.payment.received : 0) + dep.amount } });
              settleDeposit(dep.reservationId, res.order.code);
              return res;
            })
          : payDraft(input);
        openDrawerAfterCash(r.payments.filter((p) => p.status === 'confirmed').map((p) => p.method));
        return r;
      },
      getKitchenPrinter,
      updateKitchenPrinter,
      printKitchenTest,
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
    settings: {
      get: getSettings,
      update: updateSettings,
    },
    cashbook: {
      list: listCashEntries,
      create: createCashEntry,
      remove: removeCashEntry,
      review: reviewCashEntry,
      summary: cashbookSummary,
    },
    sync: {
      status: getSyncStatus,
      now: syncNow,
      reloadFromServer: () => {
        resetShopFile();
        setTimeout(() => {
          app.relaunch();
          app.exit(0);
        }, 300);
      },
    },
    bank: {
      status: getBankFeedStatus,
      poke: pokeBankFeed,
    },
    license: {
      get: getLicenseState,
      activate: async (code: string, url?: string) => switchShopIfNeeded(await activate(code, url)),
      login: async (email: string, password: string, url?: string) => switchShopIfNeeded(await login(email, password, url)),
      logout,
      user: currentUser,
      refresh: refreshLicense,
      billing: getBilling,
      renew,
      applyUnlock,
      useSoftLockToday,
      beginSale,
      endSale,
    },
    update: {
      state: getUpdateState,
      check: checkForUpdates,
      installNow: installUpdateNow,
    },
    data: {
      exportExcel,
      backupDatabase,
      showInFolder,
    },
    printer: {
      list: listPrinters,
      getSettings: getPrinterSettings,
      updateSettings: updatePrinterSettings,
      printOrder,
      printTest,
      printMemberCard,
      printVouchers: (ids: string[]) => printVouchers(ids),
    },
    app: {
      info: () => ({ version: app.getVersion(), deviceId: getDeviceId(), dbPath }),
    },
    returns: {
      returnable: (orderId: string) => returnableItems(orderId),
      list: (orderId: string) => listReturns(orderId),
      create: createReturn,
    },
    support: {
      info: supportInfo,
      report: reportIncident,
    },
    attendance: {
      employees: listAttendanceEmployees,
      punch: (employeeId: string, pin: string, lateReason?: string) => punch(employeeId, pin, lateReason),
      mine: (employeeId: string, pin: string) => myAttendance(employeeId, pin),
    },
    cupLabels: {
      getSettings: getCupLabelSettings,
      updateSettings: updateCupLabelSettings,
      preview: previewCupLabels,
      printTest: printCupLabelTest,
      printOrder: (orderId: string, itemIds?: string[]) => printOrderCupLabels(orderId, itemIds),
    },
    labels: {
      getSettings: getLabelSettings,
      updateSettings: updateLabelSettings,
      preview: previewLabels,
      print: printLabels,
    },
    vouchers: {
      list: listVouchers,
      save: saveVoucher,
      issue: issueVouchers,
      remove: removeVoucher,
      check: (code: string, customerId: string | null, subtotal: number) => checkVoucher(code, customerId, subtotal),
    },
    reports: {
      sales: (from: string, to: string, filter?: ReportFilter) => salesReport(from, to, filter),
      day: (date: string, filter?: ReportFilter) => dayReport(date, filter),
    },
    ops: {
      backupStatus: getAutoBackupStatus,
      backupNow,
      openBackupFolder,
      exportLogs,
    },
    devices: {
      getSettings: getDeviceSettings,
      updateSettings: updateDeviceSettings,
      openDrawer: openCashDrawer,
      screens: listScreens,
      openScreen: openCustomerScreen,
      closeScreen: closeCustomerScreen,
      push: (state: DisplayState) => pushDisplay(state),
      current: currentDisplay,
      pair: pairDisplay,
      list: listDisplayDevices,
      rename: (id: string, name: string) => renameDisplayDevice(id, name),
      remove: (id: string) => removeDisplayDevice(id),
    },
  };

  for (const group of Object.keys(IPC_CHANNELS) as (keyof PosApi)[]) {
    for (const fn of IPC_CHANNELS[group]) {
      const handler = (handlers[group] as Record<string, (...args: unknown[]) => unknown>)[fn]!;
      ipcMain.handle(`${group}:${fn}`, async (_event, ...args: unknown[]): Promise<IpcResult<unknown>> => {
        try {
          return { ok: true, data: await handler(...args) };
        } catch (err) {
          console.error(`[ipc] ${group}:${fn} failed`, err);
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      });
    }
  }
}
