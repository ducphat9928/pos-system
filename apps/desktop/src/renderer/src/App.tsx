import { useState } from 'react';
import { Package, ShoppingCart } from 'lucide-react';
import { ProductsPage } from './features/products/ProductsPage';
import { SalesPage } from './features/sales/SalesPage';
import { useHotkeys } from './hooks/useHotkeys';
import { AppShell, type NavItem } from './layout/AppShell';

type Page = 'sales' | 'products';

const NAV: NavItem<Page>[] = [
  { id: 'sales', label: 'Bán hàng', icon: ShoppingCart, shortcut: 'Alt+1' },
  { id: 'products', label: 'Sản phẩm', icon: Package, shortcut: 'Alt+2' },
];

export function App() {
  const [page, setPage] = useState<Page>('sales');

  useHotkeys(Object.fromEntries(NAV.map((n) => [n.shortcut!, () => setPage(n.id)])));

  return (
    <AppShell nav={NAV} active={page} onNavigate={setPage}>
      {/* Bán hàng luôn mounted để giữ giỏ hàng khi chuyển sang xem kho. */}
      <div hidden={page !== 'sales'} style={{ height: '100%' }}>
        <SalesPage active={page === 'sales'} />
      </div>
      {page === 'products' && <ProductsPage />}
    </AppShell>
  );
}
