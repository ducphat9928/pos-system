/// <reference types="vite/client" />

/** Phiên bản app (package.json), nhúng lúc build. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Địa chỉ máy chủ mặc định: MAIN_VITE_DEFAULT_SERVER=https://api.tenmien.vn pnpm --filter @pos/mobile build */
  readonly MAIN_VITE_DEFAULT_SERVER?: string;
}
