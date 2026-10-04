import { contextBridge, ipcRenderer } from 'electron';
import type { DisplayState } from '@pos/shared-types';
import {
  BANK_EVENT_CHANNEL,
  DISPLAY_STATE_CHANNEL,
  IPC_CHANNELS,
  LICENSE_CHANGED_CHANNEL,
  QR_EVENT_CHANNEL,
  UPDATE_STATE_CHANNEL,
  type BankEventNotice,
  type IpcResult,
  type PosApi,
  type PosEvents,
  type QrFeedState,
  type UpdateState,
} from '@shared/ipc';

const api: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {};

for (const [group, fns] of Object.entries(IPC_CHANNELS)) {
  api[group] = {};
  for (const fn of fns) {
    api[group][fn] = async (...args) => {
      const res = (await ipcRenderer.invoke(`${group}:${fn}`, ...args)) as IpcResult<unknown>;
      if (!res.ok) throw new Error(res.error);
      return res.data;
    };
  }
}

contextBridge.exposeInMainWorld('pos', api as unknown as PosApi);

const events: PosEvents = {
  onBankEvent(cb) {
    const listener = (_e: Electron.IpcRendererEvent, notice: BankEventNotice) => cb(notice);
    ipcRenderer.on(BANK_EVENT_CHANNEL, listener);
    return () => void ipcRenderer.removeListener(BANK_EVENT_CHANNEL, listener);
  },
  onLicenseChanged(cb) {
    const listener = () => cb();
    ipcRenderer.on(LICENSE_CHANGED_CHANNEL, listener);
    return () => void ipcRenderer.removeListener(LICENSE_CHANGED_CHANNEL, listener);
  },
  onUpdateState(cb) {
    const listener = (_e: Electron.IpcRendererEvent, s: UpdateState) => cb(s);
    ipcRenderer.on(UPDATE_STATE_CHANNEL, listener);
    return () => void ipcRenderer.removeListener(UPDATE_STATE_CHANNEL, listener);
  },
  onQrRequests(cb) {
    const listener = (_e: Electron.IpcRendererEvent, s: QrFeedState) => cb(s);
    ipcRenderer.on(QR_EVENT_CHANNEL, listener);
    return () => void ipcRenderer.removeListener(QR_EVENT_CHANNEL, listener);
  },
  onDisplayState(cb) {
    const listener = (_e: Electron.IpcRendererEvent, s: DisplayState) => cb(s);
    ipcRenderer.on(DISPLAY_STATE_CHANNEL, listener);
    return () => void ipcRenderer.removeListener(DISPLAY_STATE_CHANNEL, listener);
  },
};
contextBridge.exposeInMainWorld('posEvents', events);
