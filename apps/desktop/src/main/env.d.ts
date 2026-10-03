/** Biến môi trường lúc build (electron-vite chỉ nhúng biến có tiền tố MAIN_VITE_ vào main process). */
interface ImportMetaEnv {
  readonly MAIN_VITE_DEFAULT_SERVER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
