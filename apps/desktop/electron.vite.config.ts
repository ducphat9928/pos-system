import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const shared = { '@shared': resolve(__dirname, 'src/shared') };

// Package trong workspace (ESM) đóng gói thẳng vào bundle main/preload thay vì require() lúc chạy.
const bundleWorkspace = { externalizeDeps: { exclude: ['@pos/shared-types'] } };

export default defineConfig({
  main: {
    resolve: { alias: shared },
    build: bundleWorkspace,
  },
  preload: {
    resolve: { alias: shared },
    build: bundleWorkspace,
  },
  renderer: {
    resolve: {
      alias: { ...shared, '@renderer': resolve(__dirname, 'src/renderer/src') },
    },
    plugins: [react()],
  },
});
