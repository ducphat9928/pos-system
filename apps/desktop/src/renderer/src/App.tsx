import { useState } from 'react';
import { Package, Settings, ShoppingCart } from 'lucide-react';
import { ProductsPage } from './features/products/ProductsPage';
import { SalesPage } from './features/sales/SalesPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { useHotkeys } from './hooks/useHotkeys';
import { useShopSettings } from './hooks/useShopSettings';
import { AppShell, type NavItem } from './layout/AppShell';

type Page = 'sales' | 'products' | 'settings';

const NAV: NavItem<Page>[] = [
  { id: 'sales', label: 'Bán hàng', icon: ShoppingCart, shortcut: 'Alt+1' },
  { id: 'products', label: 'Sản phẩm', icon: Package, shortcut: 'Alt+2' },
  { id: 'settings', label: 'Cài đặt', icon: Settings, shortcut: 'Alt+3' },
];

export function App() {
  const [page, setPage] = useState<Page>('sales');
  const { settings } = useShopSettings();

  useHotkeys(Object.fromEntries(NAV.map((n) => [n.shortcut!, () => setPage(n.id)])));

  return (
    <AppShell nav={NAV} active={page} onNavigate={setPage} shopName={settings?.shopName}>
      {/* Bán hàng luôn mounted để giữ giỏ hàng khi chuyển sang xem kho. */}
      <div hidden={page !== 'sales'} style={{ height: '100%' }}>
        <SalesPage active={page === 'sales'} onOpenSettings={() => setPage('settings')} />
      </div>
      {page === 'products' && <ProductsPage />}
      {page === 'settings' && <SettingsPage />}
    </AppShell>
  );
}
