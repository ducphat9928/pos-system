import { app, ipcMain } from 'electron';
import { IPC_CHANNELS, type IpcResult, type PosApi } from '@shared/ipc';
import { getDeviceId } from './db/database';
import { cashbookSummary, createCashEntry, listCashEntries, removeCashEntry } from './repos/cashbook';
import { createCategory, listCategories } from './repos/categories';
import { createCustomer, searchCustomers } from './repos/customers';
import { cancelOrder, checkout, confirmPayment, countPendingOrders, getOrder, listOrders, salesSummary } from './repos/orders';
import { getSettings, updateSettings } from './repos/settings';
import { backupDatabase, exportExcel, showInFolder } from './exporting';
import { activate, applyUnlock, beginSale, endSale, getBilling, getLicenseState, refreshLicense, renew, useSoftLockToday } from './license';
import { checkForUpdates, getUpdateState, installUpdateNow } from './updater';
import { listBatches, listExpiringBatches } from './repos/batches';
import { setProductImage } from './product-images';
import { dayReport, salesReport } from './repos/reports';
import { getLabelSettings, previewLabels, printLabels, updateLabelSettings } from './labels';
import { createReturn, listReturns, returnableItems } from './repos/returns';
import { backupNow, exportLogs, getAutoBackupStatus, openBackupFolder } from './ops';
import { getBankFeedStatus, pokeBankFeed } from './bank-feed';
import { getSyncStatus, syncNow } from './sync';
import { getPrinterSettings, listPrinters, printOrder, printTest, updatePrinterSettings } from './printing';
import { createProduct, getProduct, listProducts, removeProduct, updateProduct } from './repos/products';
import { receiveStock } from './repos/receiving';
import { findSerial, listSerials, listStockHistory } from './repos/stock';

/** Bỏ Promise ở kiểu trả về: hàm main chạy đồng bộ (node:sqlite là sync). */
type Handlers = {
  [G in keyof PosApi]: {
    [F in keyof PosApi[G]]: PosApi[G][F] extends (...args: infer A) => Promise<infer R>
      ? (...args: A) => R | Promise<R>
      : never;
  };
};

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
    },
    stock: {
      receive: receiveStock,
      listSerials,
      findSerial,
      history: listStockHistory,
      listBatches: (productId: string) => listBatches(productId),
      expiringBatches: (days?: number) => listExpiringBatches(days),
    },
    customers: {
      search: searchCustomers,
      create: createCustomer,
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
    settings: {
      get: getSettings,
      update: updateSettings,
    },
    cashbook: {
      list: listCashEntries,
      create: createCashEntry,
      remove: removeCashEntry,
      summary: cashbookSummary,
    },
    sync: {
      status: getSyncStatus,
      now: syncNow,
    },
    bank: {
      status: getBankFeedStatus,
      poke: pokeBankFeed,
    },
    license: {
      get: getLicenseState,
      activate,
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
    },
    app: {
      info: () => ({ version: app.getVersion(), deviceId: getDeviceId(), dbPath }),
    },
    returns: {
      returnable: (orderId: string) => returnableItems(orderId),
      list: (orderId: string) => listReturns(orderId),
      create: createReturn,
    },
    labels: {
      getSettings: getLabelSettings,
      updateSettings: updateLabelSettings,
      preview: previewLabels,
      print: printLabels,
    },
    reports: {
      sales: (from: string, to: string) => salesReport(from, to),
      day: (date: string) => dayReport(date),
    },
    ops: {
      backupStatus: getAutoBackupStatus,
      backupNow,
      openBackupFolder,
      exportLogs,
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
