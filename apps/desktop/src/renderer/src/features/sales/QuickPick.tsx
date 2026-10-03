import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, LayoutGrid } from 'lucide-react';
import type { Category, Product } from '@pos/shared-types';
import { Button, cx, formatVnd } from '@pos/ui';
import { ProductThumb } from '../products/ProductThumb';

const OPEN_KEY = 'quickpick_open';

/**
 * Lưới "Chọn nhanh": sản phẩm / dịch vụ được ghim (Sản phẩm → "Hiện ở lưới Chọn nhanh"), lọc theo danh mục.
 * Bấm ô = thêm vào giỏ — hợp với nail, spa, sửa chữa, hàng bán chạy không có mã vạch.
 */
export function QuickPick({ active, onAdd }: { active: boolean; onAdd: (p: Product) => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tab, setTab] = useState<string>('all');
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const load = useCallback(async () => {
    const [p, c] = await Promise.all([window.pos.products.list({}), window.pos.categories.list()]);
    setProducts(p.filter((x) => x.pinned));
    setCategories(c);
  }, []);

  // Tải lại khi quay về màn Bán hàng (có thể vừa ghim / sửa giá ở màn Sản phẩm)
  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const tabs = useMemo(() => {
    const used = new Set(products.map((p) => p.categoryId ?? '__none'));
    const list = categories.filter((c) => used.has(c.id)).map((c) => ({ id: c.id, label: c.name }));
    if (used.has('__none') && list.length) list.push({ id: '__none', label: 'Khác' });
    return list;
  }, [products, categories]);

  if (products.length === 0) return null;
  const shown = tab === 'all' ? products : products.filter((p) => (p.categoryId ?? '__none') === tab);
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    } catch {
      /* không lưu được cũng không sao */
    }
  };

  return (
    <section className="quick-pick">
      <div className="quick-pick__head">
        <span className="quick-pick__title">
          <LayoutGrid size={16} /> Chọn nhanh
        </span>
        {open && tabs.length > 0 && (
          <div className="quick-pick__tabs">
            {[{ id: 'all', label: 'Tất cả' }, ...tabs].map((t) => (
              <button key={t.id} type="button" className={cx('quick-pick__tab', tab === t.id && 'quick-pick__tab--active')} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <Button size="sm" variant="ghost" icon={open ? ChevronUp : ChevronDown} onClick={toggle}>
          {open ? 'Thu gọn' : `Mở (${products.length})`}
        </Button>
      </div>
      {open && (
        <div className="quick-pick__grid">
          {shown.map((p) => (
            <button key={p.id} type="button" className="quick-pick__item" title={p.name} onClick={() => onAdd(p)}>
              <ProductThumb image={p.image} size={48} />
              <span className="quick-pick__name">{p.name}</span>
              <span className="quick-pick__price">{formatVnd(p.salePrice)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
