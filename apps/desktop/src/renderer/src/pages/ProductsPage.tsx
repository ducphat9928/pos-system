import { useCallback, useEffect, useRef, useState } from 'react';
import type { Category, Product } from '@pos/shared-types';
import { ProductForm } from '../components/ProductForm';
import { StockModal } from '../components/StockModal';
import { formatVnd } from '../lib/money';

type Editing = { mode: 'create' } | { mode: 'edit'; product: Product } | null;

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const modalOpen = editing !== null || stockFor !== null;

  const reload = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([
        window.pos.products.list({ search, includeInactive: true }),
        window.pos.categories.list(),
      ]);
      setProducts(p);
      setCategories(c);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => void reload(), 150);
    return () => clearTimeout(t);
  }, [reload]);

  // F2: về ô tìm kiếm (quét mã vạch); F3: thêm sản phẩm.
  useEffect(() => {
    if (modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === 'F3') {
        e.preventDefault();
        setEditing({ mode: 'create' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? '—';

  const onSaved = async () => {
    setEditing(null);
    await reload();
    searchRef.current?.focus();
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1>Sản phẩm & Kho</h1>
        <div className="toolbar">
          <input
            ref={searchRef}
            autoFocus
            className="search"
            placeholder="Tìm tên, SKU hoặc quét mã vạch… (F2)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="primary" onClick={() => setEditing({ mode: 'create' })}>
            + Thêm sản phẩm (F3)
          </button>
        </div>
      </header>

      {error && <div className="alert">{error}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Tên sản phẩm</th>
              <th>Danh mục</th>
              <th className="num">Giá bán</th>
              <th className="num">Tồn</th>
              <th className="num">BH</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr
                key={p.id}
                className={p.isActive ? '' : 'inactive'}
                onDoubleClick={() => setEditing({ mode: 'edit', product: p })}
              >
                <td className="mono">{p.sku}</td>
                <td>
                  {p.name}
                  {p.trackingMode === 'serial' && <span className="tag">Serial</span>}
                  {!p.isActive && <span className="tag muted">Ngừng bán</span>}
                </td>
                <td>{categoryName(p.categoryId)}</td>
                <td className="num">{formatVnd(p.salePrice)}</td>
                <td className={`num${p.stockQty <= p.minStockQty ? ' low' : ''}`}>
                  {p.stockQty} {p.unit}
                </td>
                <td className="num">{p.warrantyMonths ? `${p.warrantyMonths}T` : '—'}</td>
                <td className="row-actions">
                  <button className="small" onClick={() => setStockFor(p)}>
                    Nhập kho
                  </button>
                </td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr>
                <td colSpan={7} className="empty">
                  {search ? 'Không tìm thấy sản phẩm phù hợp.' : 'Chưa có sản phẩm. Bấm F3 để thêm.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">Nhấp đúp vào một dòng để sửa.</p>

      {editing && (
        <ProductForm
          product={editing.mode === 'edit' ? editing.product : null}
          categories={categories}
          onCategoryCreated={(c) => setCategories((prev) => [...prev, c])}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}

      {stockFor && (
        <StockModal
          product={stockFor}
          onChanged={() => void reload()}
          onClose={() => {
            setStockFor(null);
            searchRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
