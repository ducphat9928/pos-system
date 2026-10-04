import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@pos/ui/styles.css';
import { ToastProvider } from '@pos/ui';
import { App } from './App';
import { CustomerScreenApp } from './features/devices/CustomerScreenApp';
import { LicenseGate } from './features/license/LicenseGate';
import { LicenseProvider } from './hooks/useLicense';
import { ShopSettingsProvider } from './hooks/useShopSettings';

// Cửa sổ màn hình khách (màn hình thứ 2) dùng chung bản build renderer, mở bằng ?display=customer
const customerScreen = new URLSearchParams(location.search).get('display') === 'customer';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {customerScreen ? (
      <CustomerScreenApp />
    ) : (
      <ToastProvider>
        <LicenseProvider>
          <LicenseGate>
            <ShopSettingsProvider>
              <App />
            </ShopSettingsProvider>
          </LicenseGate>
        </LicenseProvider>
      </ToastProvider>
    )}
  </StrictMode>,
);
