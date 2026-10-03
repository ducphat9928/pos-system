import { useState } from 'react';
import { ProductsPage } from './pages/ProductsPage';

type Page = 'sales' | 'products';

const NAV: { id: Page; label: string }[] = [
  { id: 'sales', label: 'Bán hàng' },
  { id: 'products', label: 'Sản phẩm & Kho' },
];

export function App() {
  const [page, setPage] = useState<Page>('products');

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
        {page === 'products' && <ProductsPage />}
        {page === 'sales' && (
          <div className="empty">Màn hình bán hàng sẽ làm ở bước tiếp theo.</div>
        )}
      </main>
    </div>
  );
}
