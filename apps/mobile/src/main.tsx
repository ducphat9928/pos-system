import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@pos/ui/styles.css';
import './mobile.css';
import { ToastProvider } from '@pos/ui';
import { App } from './App';

// Cả khi chạy dev: service worker trả ảnh sản phẩm (img/) từ Cache Storage
if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
