import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@pos/ui/styles.css';
import { ToastProvider } from '@pos/ui';
import { App } from './App';
import { ShopSettingsProvider } from './hooks/useShopSettings';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <ShopSettingsProvider>
        <App />
      </ShopSettingsProvider>
    </ToastProvider>
  </StrictMode>,
);
