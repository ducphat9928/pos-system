/**
 * Tự cập nhật app (electron-updater, nguồn "generic"): máy chủ phục vụ `<serverUrl>/updates/latest.yml` + file cài.
 * - Kiểm lúc mở app + mỗi 6 giờ, chỉ khi gói đang dùng được (ADMIN_PLAN 5.2: trial / active / overdue_grace).
 * - Tải nền; tải xong thì tự cài khi đóng app, hoặc thu ngân bấm "Cài ngay" (bị chặn khi đang có đơn dở).
 */
import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { UPDATE_STATE_CHANNEL, type UpdateState } from '@shared/ipc';
import { getLicenseState, saleInProgress } from './license';

const CHECK_INTERVAL_MS = 6 * 60 * 60_000;
const FIRST_CHECK_DELAY_MS = 15_000;
/** Phase license còn được nhận bản mới (ok = active/trial, expiring = sắp hết hạn, grace = ân hạn). */
const UPDATE_PHASES = new Set(['ok', 'expiring', 'grace']);

let state: UpdateState = {
  status: 'disabled',
  currentVersion: app.getVersion(),
  version: null,
  percent: 0,
  lastCheckAt: null,
  error: null,
  blocked: null,
};

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(UPDATE_STATE_CHANNEL, state);
}

export function getUpdateState(): UpdateState {
  return state;
}

/** Lý do không kiểm cập nhật; null = được kiểm. */
function blockedReason(): string | null {
  const s = getLicenseState();
  if (s.status !== 'active') return 'Máy chưa kích hoạt';
  if (!UPDATE_PHASES.has(s.phase)) return 'Gói cước đã quá hạn — gia hạn để nhận bản cập nhật';
  return null;
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (state.status === 'disabled' || state.status === 'checking' || state.status === 'downloading' || state.status === 'ready') return state;
  const blocked = blockedReason();
  if (blocked) {
    setState({ blocked });
    return state;
  }
  autoUpdater.setFeedURL({ provider: 'generic', url: `${getLicenseState().serverUrl.replace(/\/+$/, '')}/updates` });
  setState({ status: 'checking', blocked: null, error: null });
  try {
    await autoUpdater.checkForUpdates();
  } catch {
    // lỗi đã được xử lý trong sự kiện 'error'
  }
  return state;
}

export function installUpdateNow(): void {
  if (state.status !== 'ready') throw new Error('Chưa có bản cập nhật đã tải xong');
  if (saleInProgress()) throw new Error('Đang có đơn chưa xong — thanh toán hoặc xoá giỏ hàng rồi cài');
  // Cài im lặng rồi mở lại app (bản cài NSIS nhớ thư mục đã chọn lúc cài đầu).
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
}

export function startAutoUpdate(): void {
  // Bản dev không có file cài để thay → tắt hẳn.
  if (!app.isPackaged) return;
  setState({ status: 'idle' });

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: () => {}, warn: console.warn, error: console.error, debug: () => {} };

  autoUpdater.on('update-available', (info) => setState({ status: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setState({ status: 'idle', lastCheckAt: new Date().toISOString() }));
  autoUpdater.on('download-progress', (p) => setState({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) =>
    setState({ status: 'ready', version: info.version, percent: 100, lastCheckAt: new Date().toISOString() }),
  );
  autoUpdater.on('error', (err) => {
    console.error('[updater]', err.message);
    setState({ status: 'error', error: 'Không kiểm / tải được bản cập nhật — sẽ thử lại sau', lastCheckAt: new Date().toISOString() });
  });

  setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY_MS);
  setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS);
}
