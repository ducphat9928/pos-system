import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@pos/ui/styles.css';
import './mobile.css';
import { ToastProvider } from '@pos/ui';
import './desktop-bridge';
import { App } from './App';
import { isNative } from './native';

// Cả khi chạy dev: service worker trả ảnh sản phẩm (img/) từ Cache Storage.
// Bản APK: file app nằm sẵn trong APK, Capacitor không chạy service worker → không đăng ký (ảnh đọc qua src/imageStore.ts)
if (!isNative && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
