import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import { ShopSettingsProvider } from './hooks/useShopSettings';
import { ToastProvider } from './ui';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <ShopSettingsProvider>
        <App />
      </ShopSettingsProvider>
    </ToastProvider>
  </StrictMode>,
);
