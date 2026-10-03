import { useState } from 'react';
import { ProductsPage } from './pages/ProductsPage';
import { SalesPage } from './pages/SalesPage';

type Page = 'sales' | 'products';

const NAV: { id: Page; label: string }[] = [
  { id: 'sales', label: 'Bán hàng' },
  { id: 'products', label: 'Sản phẩm & Kho' },
];

export function App() {
  const [page, setPage] = useState<Page>('sales');

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">POS Linh kiện</div>
        {NAV.map((item) => (
          <button
            key={item.id}
            className={`nav-item${page === item.id ? ' active' : ''}`}
            onClick={() => setPage(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {/* Bán hàng luôn mounted để giữ giỏ hàng khi chuyển sang xem kho. */}
        <div hidden={page !== 'sales'} className="page-host">
          <SalesPage active={page === 'sales'} />
        </div>
        {page === 'products' && <ProductsPage />}
      </main>
    </div>
  );
}
