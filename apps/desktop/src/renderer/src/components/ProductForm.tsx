import { useEffect, useState, type FormEvent } from 'react';
import type { Category, Product } from '@pos/shared-types';
import type { ProductInput } from '@shared/ipc';
import { MoneyInput } from './MoneyInput';

interface Props {
  /** null = tạo mới */
  product: Product | null;
  categories: Category[];
  onCategoryCreated: (c: Category) => void;
  onClose: () => void;
  onSaved: () => void;
}

const EMPTY: ProductInput = {
  sku: '',
  barcode: null,
  name: '',
  categoryId: null,
  brand: null,
  unit: 'cái',
  costPrice: 0,
  salePrice: 0,
  trackingMode: 'quantity',
  warrantyMonths: 0,
  minStockQty: 0,
  isActive: true,
  specs: {},
};

function toInput(p: Product): ProductInput {
  const { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs } = p;
  return { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs };
}

const toInt = (s: string) => (s === '' ? 0 : Math.max(0, Math.trunc(Number(s)) || 0));

export function ProductForm({ product, categories, onCategoryCreated, onClose, onSaved }: Props) {
  const [form, setForm] = useState<ProductInput>(product ? toInput(product) : EMPTY);
  const [specs, setSpecs] = useState<[string, string][]>(Object.entries(product?.specs ?? {}));
  const [initialQty, setInitialQty] = useState(0);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (fn: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input: ProductInput = {
      ...form,
      specs: Object.fromEntries(specs.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v.trim()])),
    };
    void run(() =>
      product ? window.pos.products.update(product.id, input) : window.pos.products.create(input, initialQty),
    );
  };

  const addCategory = async () => {
    if (!newCategory?.trim()) return setNewCategory(null);
    try {
      const c = await window.pos.categories.create({ name: newCategory, parentId: null });
      onCategoryCreated(c);
      set('categoryId', c.id);
      setNewCategory(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}>
        <h2>{product ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}</h2>

        <div className="grid">
          <label className="span-2">
            Tên sản phẩm *
            <input autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} />
          </label>
          <label>
            Mã SKU *
            <input className="mono" value={form.sku} onChange={(e) => set('sku', e.target.value)} />
          </label>
          <label>
            Mã vạch
            <input
              className="mono"
              value={form.barcode ?? ''}
              placeholder="Quét vào đây"
              onChange={(e) => set('barcode', e.target.value || null)}
            />
          </label>

          <label>
            Danh mục
            {newCategory === null ? (
              <select
                value={form.categoryId ?? ''}
                onChange={(e) =>
                  e.target.value === '__new' ? setNewCategory('') : set('categoryId', e.target.value || null)
                }
              >
                <option value="">— Không —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__new">+ Tạo danh mục mới…</option>
              </select>
            ) : (
              <div className="inline">
                <input
                  autoFocus
                  value={newCategory}
                  placeholder="VD: VGA, Mainboard…"
                  onChange={(e) => setNewCategory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void addCategory();
                    }
                  }}
                />
                <button type="button" onClick={() => void addCategory()}>
                  Lưu
                </button>
              </div>
            )}
          </label>
          <label>
            Thương hiệu
            <input value={form.brand ?? ''} onChange={(e) => set('brand', e.target.value || null)} />
          </label>

          <label>
            Giá nhập
            <MoneyInput value={form.costPrice} onChange={(v) => set('costPrice', v)} />
          </label>
          <label>
            Giá bán
            <MoneyInput value={form.salePrice} onChange={(v) => set('salePrice', v)} />
          </label>

          <label>
            Quản lý kho
            <select
              value={form.trackingMode}
              onChange={(e) => set('trackingMode', e.target.value as ProductInput['trackingMode'])}
            >
              <option value="quantity">Theo số lượng</option>
              <option value="serial">Theo serial / IMEI</option>
            </select>
          </label>
          <label>
            Đơn vị tính
            <input value={form.unit} onChange={(e) => set('unit', e.target.value)} />
          </label>

          <label>
            Bảo hành (tháng)
            <input
              type="number"
              min={0}
              value={form.warrantyMonths}
              onChange={(e) => set('warrantyMonths', toInt(e.target.value))}
            />
          </label>
          <label>
            Cảnh báo khi tồn ≤
            <input
              type="number"
              min={0}
              value={form.minStockQty}
              onChange={(e) => set('minStockQty', toInt(e.target.value))}
            />
          </label>

          {!product && form.trackingMode === 'quantity' && (
            <label>
              Tồn kho ban đầu
              <input type="number" min={0} value={initialQty} onChange={(e) => setInitialQty(toInt(e.target.value))} />
            </label>
          )}
          <label className="checkbox">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
            Đang bán
          </label>
        </div>

        <fieldset className="specs">
          <legend>Thông số kỹ thuật</legend>
          {specs.map(([k, v], i) => (
            <div className="inline" key={i}>
              <input
                placeholder="VD: Socket"
                value={k}
                onChange={(e) => setSpecs((s) => s.map((row, j) => (j === i ? [e.target.value, row[1]] : row)))}
              />
              <input
                placeholder="VD: LGA1700"
                value={v}
                onChange={(e) => setSpecs((s) => s.map((row, j) => (j === i ? [row[0], e.target.value] : row)))}
              />
              <button type="button" onClick={() => setSpecs((s) => s.filter((_, j) => j !== i))}>
                ✕
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setSpecs((s) => [...s, ['', '']])}>
            + Thêm thông số
          </button>
        </fieldset>

        {error && <div className="alert">{error}</div>}

        <div className="actions">
          {product &&
            (confirmDelete ? (
              <button
                type="button"
                className="danger"
                disabled={saving}
                onClick={() => void run(() => window.pos.products.remove(product.id))}
              >
                Bấm lần nữa để xoá
              </button>
            ) : (
              <button type="button" className="danger-outline" onClick={() => setConfirmDelete(true)}>
                Xoá
              </button>
            ))}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Huỷ (Esc)
          </button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      </form>
    </div>
  );
}
