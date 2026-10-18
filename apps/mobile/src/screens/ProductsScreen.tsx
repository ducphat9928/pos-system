import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, PackagePlus, Plus, Search, Tags, X } from 'lucide-react';
import type { Category, Product } from '@pos/shared-types';
import { Badge, formatVnd, Input, useDebouncedValue } from '@pos/ui';
import { CatalogSetupModal } from '../../../desktop/src/renderer/src/features/products/CatalogSetupModal';
import { ProductFormModal } from '../../../desktop/src/renderer/src/features/products/ProductFormModal';
import { StockCountModal } from '../../../desktop/src/renderer/src/features/products/StockCountModal';
import { StockModal } from '../../../desktop/src/renderer/src/features/products/StockModal';
import { pos } from '../api';
import { Thumb } from '../components/Thumb';
import { refreshImages } from '../imageStore';
import { useShopType } from '../../../desktop/src/renderer/src/hooks/useLicense';

/**
 * Sản phẩm trên điện thoại (bước M3b): tìm, thêm / sửa (chụp ảnh bằng camera — form của desktop),
 * nhập kho. Sửa ở máy nào cũng đồng bộ sang các máy khác của shop.
 */
export function ProductsScreen() {
  const shopType = useShopType();
  const [text, setText] = useState('');
  const query = useDebouncedValue(text.trim(), 150);
  const [list, setList] = useState<Product[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  /** '' = tất cả, '__none' = chưa phân loại (giống ô lọc của desktop). */
  const [categoryId, setCategoryId] = useState('');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [stockOf, setStockOf] = useState<Product | null>(null);
  const [countOf, setCountOf] = useState<Product | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);

  const load = useCallback(() => {
    void pos.products
      .list({ search: query || undefined, categoryId: categoryId === '' ? undefined : categoryId === '__none' ? null : categoryId, includeInactive: true })
      .then((r) => {
        r.sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, 'vi'));
        setList(r);
      });
  }, [query, categoryId]);

  useEffect(load, [load]);
  useEffect(() => {
    void pos.categories.list().then(setCategories);
  }, []);

  return (
    <div className="m-page">
      <div className="m-toolbar">
        <h2>{shopType.catalogLabel}</h2>
        <span className="m-muted m-small">{list ? `${list.length} ${shopType.itemLabel}` : ''}</span>
        <button type="button" className="m-chip m-chip--sm m-toolbar__end" onClick={() => setCatalogOpen(true)}>
          <Tags size={14} /> Danh mục
        </button>
      </div>
      <div className="m-sales__search">
        <Input
          icon={Search}
          placeholder={shopType.barcode ? 'Tìm tên, mã vạch, SKU…' : `Tìm tên ${shopType.itemLabel}, SKU…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          right={
            text ? (
              <button type="button" className="m-icon-btn" onClick={() => setText('')} aria-label="Xoá">
                <X size={18} />
              </button>
            ) : undefined
          }
        />
      </div>
      {categories.length > 0 && (
        <div className="m-chips m-chips--scroll">
          {[{ id: '', name: 'Tất cả' }, ...categories, { id: '__none', name: 'Chưa phân loại' }].map((c) => (
            <button key={c.id} type="button" className={categoryId === c.id ? 'm-chip m-chip--on' : 'm-chip'} onClick={() => setCategoryId(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      {list === null ? (
        <p className="m-muted">Đang tải…</p>
      ) : list.length === 0 ? (
        <div className="m-empty m-muted">{query || categoryId ? `Không có ${shopType.itemLabel} khớp` : `Chưa có ${shopType.itemLabel} — bấm + để thêm.`}</div>
      ) : (
        <div className="m-list">
          {list.map((p) => (
            <div key={p.id} className="m-list__row m-prod">
              <button type="button" className="m-prod__main" onClick={() => setEditing(p)}>
                <Thumb image={p.image} service={p.isService} size={44} />
                <span className="m-list__main">
                  <span className="m-prod__name">{p.name}</span>
                  <span className="m-muted m-small">
                    <span className="mono">{p.sku}</span>
                    {p.isService ? ' · dịch vụ' : ` · tồn ${p.stockQty}`}
                  </span>
                </span>
              </button>
              <div className="m-list__side">
                <b>{formatVnd(p.salePrice)}</b>
                {!p.isActive ? (
                  <Badge>Ngừng bán</Badge>
                ) : (
                  !p.isService && (
                    <span className="m-list__actions">
                      <button type="button" className="m-chip m-chip--sm" onClick={() => setStockOf(p)}>
                        <PackagePlus size={14} /> Nhập kho
                      </button>
                      <button type="button" className="m-chip m-chip--sm" onClick={() => setCountOf(p)}>
                        <ClipboardCheck size={14} /> Kiểm kho
                      </button>
                    </span>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <button type="button" className="m-fab" onClick={() => setEditing('new')} aria-label={`Thêm ${shopType.itemLabel}`}>
        <Plus size={26} />
      </button>

      {editing && (
        <ProductFormModal
          product={editing === 'new' ? null : editing}
          categories={categories}
          onCategoryCreated={(c) => setCategories((cs) => [...cs, c])}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refreshImages();
            load();
          }}
        />
      )}
      {stockOf && <StockModal product={stockOf} onClose={() => setStockOf(null)} onChanged={load} />}
      {catalogOpen && (
        <CatalogSetupModal
          onClose={() => setCatalogOpen(false)}
          onChanged={() => {
            void pos.categories.list().then(setCategories);
            load();
          }}
        />
      )}
      {countOf && <StockCountModal product={countOf} onClose={() => setCountOf(null)} onChanged={load} />}
    </div>
  );
}
