/**
 * Thiết bị quầy (máy POS cảm ứng + máy in + két tiền + màn hình khách / hộp QR + loa):
 * - Ngăn kéo đựng tiền: lệnh ESC/POS "mở két" gửi thẳng (RAW) tới máy in hoá đơn qua spooler Windows —
 *   két cắm cổng RJ11 của máy in. Tự mở khi thu tiền mặt (bật trong Thiết bị quầy) hoặc bấm "Mở két".
 * - Màn hình khách trên màn hình thứ 2 của máy POS: cửa sổ toàn màn hình (renderer ?display=customer).
 * - Hộp QR / máy tính bảng (backend modules/display.ts): ghép bằng mã 6 số, trạng thái đẩy lên máy chủ.
 * Cài đặt theo từng máy POS (bảng settings, không đồng bộ).
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { app, BrowserWindow, screen } from 'electron';
import { DISPLAY_STATE_CHANNEL, type CounterDeviceSettings, type DisplayDevice, type ScreenInfo } from '@shared/ipc';
import type { DisplayState } from '@pos/shared-types';
import { getDb } from './db/database';
import { getLicenseState, posRequest } from './license';
import { getPrinterSettings } from './printing';

const KEY = 'counter_devices';
const DEFAULTS: CounterDeviceSettings = {
  cashDrawer: { autoOpen: false, printerName: '' },
  customerScreen: { enabled: false, displayId: null },
  remoteDisplays: false,
};

export function getDeviceSettings(): CounterDeviceSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  const v = row ? (JSON.parse(row.value) as Partial<CounterDeviceSettings>) : {};
  return {
    cashDrawer: { ...DEFAULTS.cashDrawer, ...v.cashDrawer },
    customerScreen: { ...DEFAULTS.customerScreen, ...v.customerScreen },
    remoteDisplays: v.remoteDisplays ?? false,
  };
}

function saveDeviceSettings(s: CounterDeviceSettings): CounterDeviceSettings {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(s));
  return s;
}

export function updateDeviceSettings(input: CounterDeviceSettings): CounterDeviceSettings {
  const s = saveDeviceSettings({
    cashDrawer: { autoOpen: !!input.cashDrawer.autoOpen, printerName: input.cashDrawer.printerName.trim() },
    customerScreen: { enabled: !!input.customerScreen.enabled, displayId: input.customerScreen.displayId ?? null },
    remoteDisplays: !!input.remoteDisplays,
  });
  if (s.customerScreen.enabled) openCustomerScreen();
  else closeCustomerScreen();
  return s;
}

// ---------- Ngăn kéo đựng tiền ----------

/** ESC p m t1 t2 cho cả chân 2 và chân 5 — két nối chân nào cũng mở. */
const DRAWER_KICK = Uint8Array.from([0x1b, 0x70, 0x00, 0x19, 0xfa, 0x1b, 0x70, 0x01, 0x19, 0xfa]);

/** Gửi byte thô (RAW) tới máy in qua spooler Windows — PowerShell + winspool.drv, không cần module native. */
const RAW_PRINT_PS = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class PosRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int level, DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Khong mo duoc may in: " + printer);
    try {
      if (StartDocPrinter(h, 1, new DOCINFO { pDocName = "POS", pDataType = "RAW" }) == 0) throw new Exception("May in tu choi lenh");
      StartPagePrinter(h); int w; WritePrinter(h, data, data.Length, out w); EndPagePrinter(h); EndDocPrinter(h);
    } finally { ClosePrinter(h); }
  }
}
"@
$name = $env:POS_PRINTER
if (-not $name) { $name = (Get-CimInstance Win32_Printer -Filter "Default=true").Name }
if (-not $name) { throw "Chua co may in mac dinh" }
[PosRawPrinter]::Send($name, [Convert]::FromBase64String($env:POS_RAW))
`;

export function sendRaw(printerName: string, bytes: Uint8Array): Promise<void> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Mở két tiền hiện chỉ hỗ trợ máy Windows'));
  const encoded = Buffer.from(RAW_PRINT_PS, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      // Tên máy in + dữ liệu truyền qua biến môi trường (không ghép vào câu lệnh)
      { env: { ...process.env, POS_PRINTER: printerName, POS_RAW: Buffer.from(bytes).toString('base64') }, timeout: 20_000, windowsHide: true },
      (err, _out, stderr) => {
        if (!err) return resolve();
        const out = String(stderr || err.message);
        if (out.includes('Khong mo duoc may in')) return reject(new Error(`Không tìm thấy máy in “${printerName || 'mặc định'}” — chọn lại máy in nối két`));
        if (out.includes('Chua co may in mac dinh')) return reject(new Error('Chưa chọn máy in nối két (Windows cũng chưa có máy in mặc định)'));
        if (out.includes('May in tu choi lenh')) return reject(new Error('Máy in từ chối lệnh mở két — kiểm tra máy in đã bật, còn giấy'));
        reject(new Error('Không mở được két — kiểm tra máy in đã bật và két cắm vào cổng két (RJ11) của máy in'));
      },
    );
  });
}

export function openCashDrawer(): Promise<void> {
  const s = getDeviceSettings();
  return sendRaw(s.cashDrawer.printerName || getPrinterSettings().printerName, DRAWER_KICK);
}

/** Gọi sau khi thanh toán xong: thu tiền mặt + đã bật tự mở két → mở (lỗi chỉ ghi log, không chặn bán). */
export function openDrawerAfterCash(methods: string[]): void {
  if (!methods.includes('cash') || !getDeviceSettings().cashDrawer.autoOpen) return;
  openCashDrawer().catch((err: Error) => console.warn('[devices] mở két lỗi:', err.message));
}

// ---------- Màn hình khách trên màn hình thứ 2 ----------

let customerWin: BrowserWindow | null = null;
let lastState: DisplayState | null = null;

export function listScreens(): ScreenInfo[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `${d.label || `Màn hình ${i + 1}`} (${d.size.width}×${d.size.height})`,
    primary: d.id === primary,
  }));
}

export function openCustomerScreen(): void {
  const { customerScreen } = getDeviceSettings();
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const target = displays.find((d) => d.id === customerScreen.displayId) ?? displays.find((d) => d.id !== primary.id) ?? primary;
  if (customerWin && !customerWin.isDestroyed()) {
    customerWin.setBounds(target.bounds);
    customerWin.show();
    return;
  }
  const onSecond = target.id !== primary.id;
  customerWin = new BrowserWindow({
    ...target.bounds,
    // Màn hình thứ 2: toàn màn hình, không viền; chỉ 1 màn hình (xem thử): cửa sổ thường đóng được
    fullscreen: onSecond,
    frame: !onSecond,
    width: onSecond ? target.bounds.width : 900,
    height: onSecond ? target.bounds.height : 600,
    autoHideMenuBar: true,
    title: 'Màn hình khách',
    backgroundColor: '#ffffff',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  customerWin.on('closed', () => (customerWin = null));
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) void customerWin.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?display=customer`);
  else void customerWin.loadFile(join(__dirname, '../renderer/index.html'), { query: { display: 'customer' } });
}

export function closeCustomerScreen(): void {
  if (customerWin && !customerWin.isDestroyed()) customerWin.close();
  customerWin = null;
}

/** Mở app: đã bật màn hình khách và có màn hình thứ 2 → mở luôn. */
export function startCustomerScreen(): void {
  if (getDeviceSettings().customerScreen.enabled && screen.getAllDisplays().length > 1) openCustomerScreen();
}

// ---------- Đẩy trạng thái tới màn hình khách / hộp QR ----------

let sending = false;
let queued: DisplayState | null = null;
let remoteDownUntil = 0;

async function pushRemote(): Promise<void> {
  if (sending || !queued) return;
  const state = queued;
  queued = null;
  sending = true;
  try {
    await posRequest('POST', '/pos/display/state', { state });
  } catch {
    remoteDownUntil = Date.now() + 30_000; // mất mạng — thôi gửi 30 giây, bán hàng không bị ảnh hưởng
  } finally {
    sending = false;
    if (queued) void pushRemote();
  }
}

export function pushDisplay(state: DisplayState): void {
  lastState = state;
  if (customerWin && !customerWin.isDestroyed()) customerWin.webContents.send(DISPLAY_STATE_CHANNEL, state);
  const lic = getLicenseState();
  if (!getDeviceSettings().remoteDisplays || lic.status !== 'active' || Date.now() < remoteDownUntil) return;
  queued = state; // chỉ gửi trạng thái mới nhất (giỏ đổi liên tục)
  void pushRemote();
}

export const currentDisplay = (): DisplayState | null => lastState;

// ---------- Hộp QR / máy tính bảng ----------

export async function pairDisplay(): Promise<{ code: string; expiresAt: string; url: string }> {
  const r = await posRequest<{ code: string; expiresAt: string; url: string }>('POST', '/pos/display/pair', {}, 'Cần Internet để ghép hộp QR');
  saveDeviceSettings({ ...getDeviceSettings(), remoteDisplays: true });
  return r;
}

export async function listDisplayDevices(): Promise<DisplayDevice[]> {
  const list = await posRequest<DisplayDevice[]>('GET', '/pos/display/devices', undefined, 'Cần Internet để xem danh sách hộp QR');
  const s = getDeviceSettings();
  // Không còn thiết bị nào → khỏi gửi trạng thái lên máy chủ
  if (s.remoteDisplays !== list.length > 0) saveDeviceSettings({ ...s, remoteDisplays: list.length > 0 });
  return list;
}

export async function renameDisplayDevice(id: string, name: string): Promise<void> {
  await posRequest('PATCH', `/pos/display/devices/${encodeURIComponent(id)}`, { name });
}

export async function removeDisplayDevice(id: string): Promise<void> {
  await posRequest('DELETE', `/pos/display/devices/${encodeURIComponent(id)}`);
}
