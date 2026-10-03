/**
 * electron cho Worker:
 * - app.getVersion() — license/index.ts gửi phiên bản lúc kích hoạt;
 * - BrowserWindow.getAllWindows() — realtime.ts / bank-feed.ts phát sự kiện cho giao diện:
 *   một "cửa sổ" giả chuyển webContents.send(...) thành postMessage về luồng giao diện.
 */
import { postEvent } from '../events';

export const app = {
  getVersion: (): string => `web-${__APP_VERSION__}`,
};

const uiWindow = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload?: unknown) => postEvent(channel, payload) },
};

export const BrowserWindow = {
  getAllWindows: () => [uiWindow],
};
