import { useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import type { Category, Product } from '@pos/shared-types';
import type { ProductInput } from '@shared/ipc';
import {
  Alert,
  Button,
  Checkbox,
  Field,
  FormGrid,
  IconButton,
  Input,
  Modal,
  MoneyInput,
  NumberInput,
  Select,
  Stack,
  useToast,
} from '@pos/ui';
import { useFeature } from '../../hooks/useLicense';
import { ProductImagePicker } from './ProductImagePicker';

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
  const { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs, trackBatches, isService, pinned } = p;
  return { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs, trackBatches, isService, pinned };
}

export function ProductFormModal({ product, categories, onCategoryCreated, onClose, onSaved }: Props) {
  const toast = useToast();
  const serialAllowed = useFeature('serialTracking');
  const batchAllowed = useFeature('batchExpiry');
  const [form, setForm] = useState<ProductInput>(product ? toInput(product) : EMPTY);
  const [specs, setSpecs] = useState<[string, string][]>(Object.entries(product?.specs ?? {}));
  const [initialQty, setInitialQty] = useState(0);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** undefined = giữ ảnh cũ, null = bỏ ảnh, Uint8Array = ảnh mới. */
  const [image, setImage] = useState<Uint8Array | null | undefined>(undefined);

  const set = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const margin = form.salePrice - form.costPrice;

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      toast.success(message, form.name);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    const input: ProductInput = {
      ...form,
      specs: Object.fromEntries(specs.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v.trim()])),
    };
    void run(async () => {
      const saved = product ? await window.pos.products.update(product.id, input) : await window.pos.products.create(input, initialQty);
      if (image !== undefined) await window.pos.products.setImage(saved.id, image);
    }, product ? 'Đã lưu sản phẩm' : 'Đã thêm sản phẩm');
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
    <Modal
      title={product ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}
      subtitle={product ? product.sku : 'Thông tin có dấu * là bắt buộc'}
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {product &&
            (confirmDelete ? (
              <Button
                variant="danger"
                icon={Trash2}
                loading={saving}
                onClick={() => void run(() => window.pos.products.remove(product.id), 'Đã xoá sản phẩm')}
              >
                Xác nhận xoá
              </Button>
            ) : (
              <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirmDelete(true)}>
                Xoá
              </Button>
            ))}
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={Save} loading={saving}>
            Lưu
          </Button>
        </>
      }
    >
      <Stack gap={20}>
        {error && <Alert>{error}</Alert>}
        <ProductImagePicker current={product?.image ?? null} value={image} onChange={setImage} onError={setError} />
        <FormGrid>
          <Field label="Tên sản phẩm" required full>
            <Input autoFocus value={form.name} placeholder="VD: ASUS Dual RTX 4060 8GB" onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Mã SKU" required hint="Mã nội bộ, tự viết hoa">
            <Input className="mono" value={form.sku} placeholder="VD: VGA-4060" onChange={(e) => set('sku', e.target.value)} />
          </Field>
          <Field label="Mã vạch" hint="Quét mã vạch trên hộp vào đây">
            <Input className="mono" value={form.barcode ?? ''} onChange={(e) => set('barcode', e.target.value || null)} />
          </Field>
          <Field label="Danh mục">
            {newCategory === null ? (
              <Select
                value={form.categoryId ?? ''}
                onChange={(e) => (e.target.value === '__new' ? setNewCategory('') : set('categoryId', e.target.value || null))}
              >
                <option value="">— Chưa phân loại —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__new">+ Tạo danh mục mới…</option>
              </Select>
            ) : (
              <div className="row">
                <Input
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
                <Button icon={Plus} onClick={() => void addCategory()}>
                  Tạo
                </Button>
              </div>
            )}
          </Field>
          <Field label="Thương hiệu">
            <Input value={form.brand ?? ''} placeholder="VD: ASUS" onChange={(e) => set('brand', e.target.value || null)} />
          </Field>
        </FormGrid>

        <FormGrid cols={3}>
          <Field label="Giá nhập">
            <MoneyInput value={form.costPrice} onChange={(v) => set('costPrice', v)} />
          </Field>
          <Field
            label="Giá bán"
            hint={
              form.salePrice > 0 && form.costPrice > 0 ? (
                <span className={margin < 0 ? 'text-danger' : 'text-success'}>
                  Lãi {margin.toLocaleString('vi-VN')} ₫ ({Math.round((margin / form.salePrice) * 100)}%)
                </span>
              ) : undefined
            }
          >
            <MoneyInput value={form.salePrice} onChange={(v) => set('salePrice', v)} />
          </Field>
          <Field label="Bảo hành (tháng)">
            <NumberInput value={form.warrantyMonths} onChange={(v) => set('warrantyMonths', v)} />
          </Field>
          <Field
            label="Quản lý kho"
            hint={
              form.isService
                ? 'Không quản lý tồn kho — nail, spa, sửa chữa, công lắp đặt…'
                : !serialAllowed && form.trackingMode !== 'serial'
                  ? 'Quản lý serial/IMEI có ở gói Bán lẻ Nâng cao'
                  : form.trackingMode === 'serial'
                    ? 'Mỗi sản phẩm có serial riêng'
                    : 'Chỉ đếm số lượng'
            }
          >
            <Select
              value={form.isService ? 'service' : form.trackingMode}
              onChange={(e) => {
                const v = e.target.value;
                // Dịch vụ: kiểu số lượng nhưng không quản lý kho; mặc định ghim vào Chọn nhanh
                if (v === 'service') setForm((f) => ({ ...f, trackingMode: 'quantity', isService: true, trackBatches: false, pinned: f.isService ? f.pinned : true }));
                else setForm((f) => ({ ...f, trackingMode: v as ProductInput['trackingMode'], isService: false }));
              }}
            >
              <option value="quantity">Theo số lượng</option>
              <option value="serial" disabled={!serialAllowed && product?.trackingMode !== 'serial'}>
                Theo serial / IMEI{serialAllowed ? '' : ' (gói Nâng cao)'}
              </option>
              <option value="service">Dịch vụ (không quản lý kho)</option>
            </Select>
          </Field>
          <Field label="Đơn vị tính">
            <Input value={form.unit} onChange={(e) => set('unit', e.target.value)} />
          </Field>
          <Field label="Cảnh báo khi tồn ≤">
            <NumberInput value={form.minStockQty} onChange={(v) => set('minStockQty', v)} />
          </Field>
          {!product && form.trackingMode === 'quantity' && !form.trackBatches && !form.isService && (
            <Field label="Tồn kho ban đầu">
              <NumberInput value={initialQty} onChange={setInitialQty} />
            </Field>
          )}
        </FormGrid>

        <Checkbox checked={form.isActive} onChange={(v) => set('isActive', v)} label="Đang kinh doanh (hiện khi bán hàng)" />
        <Checkbox checked={!!form.pinned} onChange={(v) => set('pinned', v)} label="Hiện ở lưới Chọn nhanh khi bán (bấm 1 lần là vào giỏ)" />
        {form.trackingMode === 'quantity' && !form.isService && (batchAllowed || form.trackBatches) && (
          <Checkbox
            checked={!!form.trackBatches}
            onChange={(v) => set('trackBatches', v)}
            label="Quản lý theo lô / hạn dùng — nhập kho kèm hạn dùng, bán tự trừ lô hết hạn trước, không bán hàng hết hạn"
          />
        )}

        <Stack gap={8}>
          <span className="ui-field__label">Thông số kỹ thuật</span>
          {specs.map(([k, v], i) => (
            <div className="row" key={i}>
              <div style={{ width: 200 }}>
                <Input
                  placeholder="VD: Socket"
                  value={k}
                  onChange={(e) => setSpecs((s) => s.map((row, j) => (j === i ? [e.target.value, row[1]] : row)))}
                />
              </div>
              <Input
                placeholder="VD: LGA1700"
                value={v}
                onChange={(e) => setSpecs((s) => s.map((row, j) => (j === i ? [row[0], e.target.value] : row)))}
              />
              <IconButton icon={X} label="Xoá thông số" onClick={() => setSpecs((s) => s.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div>
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setSpecs((s) => [...s, ['', '']])}>
              Thêm thông số
            </Button>
          </div>
        </Stack>
      </Stack>
    </Modal>
  );
}
