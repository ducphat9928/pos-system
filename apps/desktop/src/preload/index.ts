import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type IpcResult, type PosApi } from '@shared/ipc';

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
