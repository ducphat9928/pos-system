import type { PosApi, PosEvents } from '../shared/ipc';

declare global {
  interface Window {
    pos: PosApi;
    posEvents: PosEvents;
  }
}

export {};
