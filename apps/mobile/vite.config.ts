import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, normalizePath, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

const desktopSrc = normalizePath(resolve(__dirname, '../desktop/src'));
const desktopMain = `${desktopSrc}/main`;
const shim = (name: string) => resolve(__dirname, 'src/worker/shims', name);

/**
 * Worker chạy lại nguyên logic bán hàng của desktop (src/main/repos, sync, license); giao diện dùng lại vài
 * component desktop (form sản phẩm, nhập kho, chọn khách, trả hàng — gọi window.pos như desktop).
 * Module nào đụng Node/Electron thì thay bằng bản cho trình duyệt:
 * - node:sqlite → sqlite-wasm (OPFS), node:crypto/os, electron → shim nhỏ;
 * - license/verify.ts (node:crypto), product-images.ts (file hệ thống), renderer lib/image.ts (posimg://) → bản của mobile.
 */
const REPLACE: Record<string, string> = {
  [`${desktopMain}/license/verify.ts`]: resolve(__dirname, 'src/worker/verify.ts'),
  [`${desktopMain}/product-images.ts`]: resolve(__dirname, 'src/worker/product-images.ts'),
  [`${desktopSrc}/renderer/src/lib/image.ts`]: resolve(__dirname, 'src/lib/image.ts'),
};

function desktopOverrides(): Plugin {
  return {
    name: 'pos-desktop-overrides',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !normalizePath(importer).startsWith(desktopSrc) || !source.startsWith('.')) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      const target = r && REPLACE[normalizePath(r.id)];
      return target ?? null;
    },
  };
}

const alias = {
  '@shared': resolve(__dirname, '../desktop/src/shared'),
  // Module desktop import '@pos/shared-types' — trỏ thẳng mã nguồn để build không cần node_modules của desktop
  '@pos/shared-types': resolve(__dirname, '../../packages/shared-types/src/index.ts'),
  'node:sqlite': shim('sqlite.ts'),
  'node:crypto': shim('crypto.ts'),
  'node:os': shim('os.ts'),
  electron: shim('electron.ts'),
};

// Build ra apps/web/public/app → web Next phục vụ tại https://<tên miền>/app/
export default defineConfig({
  base: '/app/',
  envPrefix: ['VITE_', 'MAIN_VITE_'],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [desktopOverrides(), react()],
  // Component desktop import react / @pos/ui… → luôn lấy bản của app mobile (một React duy nhất; Docker không cài node_modules desktop)
  resolve: { alias, dedupe: ['react', 'react-dom', '@pos/ui', 'lucide-react', 'qrcode'] },
  worker: { format: 'es', plugins: () => [desktopOverrides()] },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir: resolve(__dirname, '../web/public/app'), emptyOutDir: true, target: 'es2022' },
  server: { port: 5180, host: true },
});
