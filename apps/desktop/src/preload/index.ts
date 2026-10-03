import { contextBridge, ipcRenderer } from 'electron';
import { BANK_EVENT_CHANNEL, IPC_CHANNELS, type BankEventNotice, type IpcResult, type PosApi, type PosEvents } from '@shared/ipc';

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
};
contextBridge.exposeInMainWorld('posEvents', events);
