import { join } from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { openShopDatabase, bindShop, boundTenant } from './shop-db';
import { registerIpc } from './ipc';
import { startBankFeed } from './bank-feed';
import { startQrFeed } from './qr-orders';
import { startRealtime } from './realtime';
import { startSync } from './sync';
import { startCustomerScreen } from './devices';
import { startAutoUpdate } from './updater';
import { initLogging } from './logging';
import { handleImageScheme, registerImageScheme } from './product-images';
import { startAutoBackup } from './ops';
import { getLicenseState, startLicenseAutoRefresh } from './license';
import { ensureDefaultStaff } from './repos/staff';
import { BRAND } from '@pos/shared-types';

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: BRAND.name,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  // Link ngoài mở bằng trình duyệt mặc định, không mở trong app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

// Thư mục dữ liệu cố định, không theo productName — đổi tên app không được sinh DB mới (mất license, mã máy mới).
// Bản cài: %APPDATA%/PosLinhKien (tên ASCII, có từ trước khi đổi tên Mở Hàng). Bản dev: thư mục cũ "POS Linh kiện".
// Phải đặt trước khi app ready và trước requestSingleInstanceLock.
app.setPath('userData', join(app.getPath('appData'), app.isPackaged ? 'PosLinhKien' : 'POS Linh kiện'));
// Kiểm thử tự động: thư mục dữ liệu riêng, không đụng DB thật của máy
if (process.env['POS_E2E_USER_DATA']) app.setPath('userData', process.env['POS_E2E_USER_DATA']);

initLogging();
registerImageScheme();

// Ô ngày giờ, định dạng số của Chromium theo tiếng Việt (dd/mm/yyyy, 24h).
app.commandLine.appendSwitch('lang', 'vi');

// Chỉ cho chạy một cửa sổ app: mở lần hai thì focus cửa sổ cũ (tránh hai tiến trình cùng ghi SQLite).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(() => {
    handleImageScheme();
    let shop = openShopDatabase(app.getPath('userData'));
    // pos.sqlite từ bản cũ đang đăng nhập: gắn với cửa hàng của license hiện có, hoặc sang file mới nếu không chắc là của cửa hàng này
    const lic = getLicenseState();
    if (lic.status === 'active' && !boundTenant() && bindShop(lic.claims.tenant.id)) shop = openShopDatabase(app.getPath('userData'));
    const { dbPath, backupDir } = shop;
    ensureDefaultStaff();
    registerIpc(dbPath);
    createWindow();
    startLicenseAutoRefresh();
    startBankFeed();
    startRealtime();
    startSync();
    startCustomerScreen();
    startQrFeed();
    startAutoUpdate();
    startAutoBackup(backupDir);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
