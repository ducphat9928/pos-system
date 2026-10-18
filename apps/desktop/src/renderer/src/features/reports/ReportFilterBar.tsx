import { useEffect, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import type { Category, Product } from '@pos/shared-types';
import type { ReportFilter } from '@shared/ipc';
import { Button, IconButton, Input, Select, cx, useDebouncedValue } from '@pos/ui';
import { useShopWords } from '../../hooks/useLicense';

/** Khung giờ hay dùng (đêm = qua 0 giờ). */
const HOUR_PRESETS: { label: string; from: number; to: number }[] = [
  { label: 'Cả ngày', from: 0, to: 24 },
  { label: 'Sáng 6–11h', from: 6, to: 11 },
  { label: 'Trưa 11–14h', from: 11, to: 14 },
  { label: 'Chiều 14–18h', from: 14, to: 18 },
  { label: 'Tối 18–22h', from: 18, to: 22 },
  { label: 'Đêm 22–6h', from: 22, to: 6 },
];

export const hourLabel = (f: { hourFrom?: number; hourTo?: number }) => `${f.hourFrom ?? 0}h – ${(f.hourTo ?? 24) === 24 ? '24' : f.hourTo}h`;

interface Props {
  value: ReportFilter;
  onChange: (f: ReportFilter) => void;
  /** Tên món đang lọc (khi chọn từ bảng theo món). */
  productName: string | null;
  onProductName: (name: string | null) => void;
}

/** Lọc báo cáo theo khung giờ + theo món / danh mục. */
export function ReportFilterBar({ value, onChange, productName, onProductName }: Props) {
  const { item } = useShopWords();
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const q = useDebouncedValue(search.trim(), 150);
  const from = value.hourFrom ?? 0;
  const to = value.hourTo ?? 24;

  useEffect(() => {
    void window.pos.categories.list().then(setCategories);
  }, []);
  useEffect(() => {
    if (!q) return setResults([]);
    let cancelled = false;
    void window.pos.products.list({ search: q, includeInactive: true }).then((r) => !cancelled && setResults(r.slice(0, 8)));
    return () => {
      cancelled = true;
    };
  }, [q]);

  const setHours = (hourFrom: number, hourTo: number) => onChange({ ...value, hourFrom, hourTo });
  const pickProduct = (p: Product | null) => {
    onChange({ ...value, productId: p?.id ?? null, categoryId: null });
    onProductName(p?.name ?? null);
    setSearch('');
    setResults([]);
  };

  return (
    <div className="report-filter">
      <div className="report-filter__hours">
        <Clock size={16} className="muted" />
        {HOUR_PRESETS.map((p) => (
          <button key={p.label} type="button" className={cx('report-chip', from === p.from && to === p.to && 'report-chip--on')} onClick={() => setHours(p.from, p.to)}>
            {p.label}
          </button>
        ))}
        <span className="report-filter__custom">
          <Select value={from} aria-label="Từ giờ" onChange={(e) => setHours(Number(e.target.value), to === Number(e.target.value) ? (to % 24) + 1 : to)}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {h}h
              </option>
            ))}
          </Select>
          <span className="muted">→</span>
          <Select value={to} aria-label="Đến giờ" onChange={(e) => Number(e.target.value) !== from && setHours(from, Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
              <option key={h} value={h} disabled={h === from}>
                {h}h
              </option>
            ))}
          </Select>
        </span>
      </div>

      <div className="report-filter__items">
        <div style={{ width: 200 }}>
          <Select
            value={value.categoryId ?? ''}
            aria-label="Danh mục"
            onChange={(e) => {
              onChange({ ...value, categoryId: e.target.value || null, productId: null });
              onProductName(null);
            }}
          >
            <option value="">Mọi danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        {value.productId ? (
          <span className="report-chip report-chip--on">
            Món: {productName ?? '…'}
            <IconButton size="sm" icon={X} label={`Bỏ lọc ${item}`} onClick={() => pickProduct(null)} />
          </span>
        ) : (
          <div className="report-filter__search">
            <Input size="sm" icon={Search} placeholder={`Lọc theo ${item}…`} value={search} onChange={(e) => setSearch(e.target.value)} />
            {results.length > 0 && (
              <ul className="ui-popover">
                {results.map((p) => (
                  <li key={p.id} className="ui-option" onMouseDown={() => pickProduct(p)}>
                    {p.name}
                    <span className="muted mono" style={{ marginLeft: 'auto', fontSize: 12 }}>
                      {p.sku}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {(from !== 0 || to !== 24 || value.productId || value.categoryId) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange({});
              onProductName(null);
            }}
          >
            Bỏ lọc
          </Button>
        )}
      </div>
    </div>
  );
}
