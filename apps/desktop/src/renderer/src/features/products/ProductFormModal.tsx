import { useEffect, useState } from 'react';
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
  useFieldErrors,
  useToast,
} from '@pos/ui';
import type { ShopTypePreset } from '@pos/shared-types';
import { useFeature, useShopType, useShopWords } from '../../hooks/useLicense';
import { ProductImagePicker } from './ProductImagePicker';
import { expiryBadge } from './StockModal';

interface Props {
  /** null = tạo mới */
  product: Product | null;
  categories: Category[];
  onCategoryCreated: (c: Category) => void;
  onClose: () => void;
  onSaved: () => void;
}

type ErrKey = keyof ProductInput | 'initialQty' | 'initialExpiry' | 'newCategory';

/** Lỗi kiểm tra từ máy (repo) → ô tương ứng; không nhận ra thì null (báo trên cùng). */
function fieldOf(msg: string): ErrKey | null {
  if (/^Mã SKU/.test(msg)) return 'sku';
  if (/^Tên sản phẩm/.test(msg)) return 'name';
  if (/^Mã vạch/.test(msg)) return 'barcode';
  if (/^Giá nhập/.test(msg)) return 'costPrice';
  if (/^Giá bán/.test(msg)) return 'salePrice';
  if (/^Số tháng bảo hành/.test(msg)) return 'warrantyMonths';
  if (/^Tồn kho tối thiểu/.test(msg)) return 'minStockQty';
  if (/^Tồn kho ban đầu|^Dịch vụ không có tồn kho|tồn ban đầu|không nhập số lượng/.test(msg)) return 'initialQty';
  if (/kiểu quản lý kho|chuyển thành dịch vụ/.test(msg)) return 'trackingMode';
  if (/^Nhập hạn dùng/.test(msg)) return 'initialExpiry';
  if (/cảnh báo hạn dùng/.test(msg)) return 'expiryWarnDays';
  return null;
}

/** Ví dụ trong ô nhập theo loại hình — linh kiện PC chỉ hợp cửa hàng điện thoại / linh kiện. */
function examples(shop: ShopTypePreset) {
  if (shop.itemLabel === 'món') return { name: 'Trà sữa trân châu', sku: 'TS-TC', category: 'Trà sữa, Cà phê…', brand: '' };
  if (shop.itemLabel === 'dịch vụ') return { name: 'Sơn gel móng tay', sku: 'NAIL-GEL', category: 'Làm móng tay, Chăm sóc…', brand: 'OPI' };
  if (shop.warranty) return { name: 'ASUS Dual RTX 4060 8GB', sku: 'VGA-4060', category: 'VGA, Mainboard…', brand: 'ASUS' };
  return { name: 'Sữa tươi Vinamilk 1L', sku: 'SUA-VNM-1L', category: 'Sữa, Bánh kẹo…', brand: 'Vinamilk' };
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
  const { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs, trackBatches, expiryWarnDays, isService, pinned } = p;
  return { sku, barcode, name, categoryId, brand, unit, costPrice, salePrice, trackingMode, warrantyMonths, minStockQty, isActive, specs, trackBatches, expiryWarnDays, isService, pinned };
}

export function ProductFormModal({ product, categories, onCategoryCreated, onClose, onSaved }: Props) {
  const toast = useToast();
  const serialAllowed = useFeature('serialTracking');
  const shopType = useShopType();
  const { item } = useShopWords();
  const ex = examples(shopType);
  const showSerial = shopType.warranty || product?.trackingMode === 'serial';
  const batchAllowed = useFeature('batchExpiry');
  const [form, setForm] = useState<ProductInput>(
    // Tiệm nail / spa: thêm mới mặc định là dịch vụ (không quản lý kho), ghim vào Chọn nhanh
    product ? toInput(product) : shopType.itemLabel === 'dịch vụ' ? { ...EMPTY, isService: true, pinned: true, unit: 'lần' } : EMPTY,
  );
  const [specs, setSpecs] = useState<[string, string][]>(Object.entries(product?.specs ?? {}));
  const [initialQty, setInitialQty] = useState(0);
  // Sản phẩm theo lô: tồn ban đầu là một lô có hạn dùng
  const [initialExpiry, setInitialExpiry] = useState('');
  const [initialBatchNo, setInitialBatchNo] = useState('');
  // Đọc thẳng (form này dùng chung với app điện thoại — không có ShopSettingsProvider)
  const [defaultWarnDays, setDefaultWarnDays] = useState(30);
  useEffect(() => {
    void window.pos.settings.get().then((s) => s.expiryWarnDays && setDefaultWarnDays(s.expiryWarnDays));
  }, []);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** undefined = giữ ảnh cũ, null = bỏ ảnh, Uint8Array = ảnh mới. */
  const [image, setImage] = useState<Uint8Array | null | undefined>(undefined);

  const fe = useFieldErrors<ErrKey>();
  const set = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    fe.clear(key);
  };

  const margin = form.salePrice - form.costPrice;

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      toast.success(message, form.name);
      onSaved();
    } catch (e) {
      const msg = (e as Error).message;
      const key = fieldOf(msg);
      if (key) fe.setErrors({ [key]: msg });
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    setError(null);
    const ok = fe.check({
      name: !form.name.trim() && 'Nhập tên sản phẩm',
      sku: !form.sku.trim() && 'Nhập mã SKU',
      initialExpiry: !product && form.trackBatches && initialQty > 0 && !initialExpiry && 'Nhập hạn dùng của lô (in trên bao bì)',
    });
    if (!ok) return;
    const input: ProductInput = {
      ...form,
      specs: Object.fromEntries(specs.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v.trim()])),
    };
    const batch = form.trackBatches && initialQty > 0 ? { expiryDate: initialExpiry, batchNo: initialBatchNo || null } : null;
    void run(async () => {
      const saved = product ? await window.pos.products.update(product.id, input) : await window.pos.products.create(input, initialQty, batch);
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
      fe.setErrors({ newCategory: (e as Error).message });
    }
  };

  return (
    <Modal
      title={product ? `Sửa ${item}` : `Thêm ${item}`}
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
          <Field label={`Tên ${item}`} required full error={fe.errors.name}>
            <Input autoFocus value={form.name} placeholder={`VD: ${ex.name}`} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Mã SKU" required error={fe.errors.sku} hint="Mã nội bộ, tự viết hoa">
            <Input className="mono" value={form.sku} placeholder={`VD: ${ex.sku}`} onChange={(e) => set('sku', e.target.value)} />
          </Field>
          {/* Mã vạch / bảo hành / serial / thông số chỉ hiện ở loại hình cần (hoặc khi mặt hàng đã có dữ liệu) */}
          {(shopType.barcode || form.barcode) && (
            <Field label="Mã vạch" error={fe.errors.barcode} hint="Quét mã vạch trên hộp vào đây">
              <Input className="mono" value={form.barcode ?? ''} onChange={(e) => set('barcode', e.target.value || null)} />
            </Field>
          )}
          <Field label="Danh mục" error={fe.errors.newCategory}>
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
                  placeholder={`VD: ${ex.category}`}
                  onChange={(e) => {
                    setNewCategory(e.target.value);
                    fe.clear('newCategory');
                  }}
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
          <Field label="Thương hiệu" error={fe.errors.brand}>
            <Input value={form.brand ?? ''} placeholder={ex.brand ? `VD: ${ex.brand}` : undefined} onChange={(e) => set('brand', e.target.value || null)} />
          </Field>
        </FormGrid>

        <FormGrid cols={3}>
          <Field label="Giá nhập" error={fe.errors.costPrice}>
            <MoneyInput value={form.costPrice} onChange={(v) => set('costPrice', v)} />
          </Field>
          <Field
            label="Giá bán"
            error={fe.errors.salePrice}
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
          {(shopType.warranty || form.warrantyMonths > 0) && (
            <Field label="Bảo hành (tháng)" error={fe.errors.warrantyMonths}>
              <NumberInput value={form.warrantyMonths} onChange={(v) => set('warrantyMonths', v)} />
            </Field>
          )}
          <Field
            label="Quản lý kho"
            error={fe.errors.trackingMode}
            hint={
              form.isService
                ? 'Không quản lý tồn kho — nail, spa, sửa chữa, công lắp đặt…'
                : showSerial && !serialAllowed && form.trackingMode !== 'serial'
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
                fe.clear('trackingMode', 'initialQty');
                // Dịch vụ: kiểu số lượng nhưng không quản lý kho; mặc định ghim vào Chọn nhanh
                if (v === 'service') setForm((f) => ({ ...f, trackingMode: 'quantity', isService: true, trackBatches: false, pinned: f.isService ? f.pinned : true }));
                else setForm((f) => ({ ...f, trackingMode: v as ProductInput['trackingMode'], isService: false }));
              }}
            >
              <option value="quantity">Theo số lượng</option>
              {showSerial && (
                <option value="serial" disabled={!serialAllowed && product?.trackingMode !== 'serial'}>
                  Theo serial / IMEI{serialAllowed ? '' : ' (gói Nâng cao)'}
                </option>
              )}
              <option value="service">Dịch vụ (không quản lý kho)</option>
            </Select>
          </Field>
          <Field label="Đơn vị tính" error={fe.errors.unit}>
            <Input value={form.unit} onChange={(e) => set('unit', e.target.value)} />
          </Field>
          <Field label="Cảnh báo khi tồn ≤" error={fe.errors.minStockQty}>
            <NumberInput value={form.minStockQty} onChange={(v) => set('minStockQty', v)} />
          </Field>
          {!product && form.trackingMode === 'quantity' && !form.isService && (
            <Field label="Tồn kho ban đầu" error={fe.errors.initialQty}>
              <NumberInput
                value={initialQty}
                onChange={(v) => {
                  setInitialQty(v);
                  fe.clear('initialQty', 'initialExpiry');
                }}
              />
            </Field>
          )}
        </FormGrid>

        {form.trackBatches && (
          <FormGrid>
            {!product && initialQty > 0 && (
              <>
                <Field label="Hạn sử dụng" required error={fe.errors.initialExpiry} hint={initialExpiry ? expiryBadge(initialExpiry, form.expiryWarnDays ?? defaultWarnDays).label : 'Của lô tồn ban đầu — in trên bao bì'}>
                  <Input
                    type="date"
                    value={initialExpiry}
                    onChange={(e) => {
                      setInitialExpiry(e.target.value);
                      fe.clear('initialExpiry');
                    }}
                  />
                </Field>
                <Field label="Số lô" hint="Không bắt buộc">
                  <Input className="mono" value={initialBatchNo} onChange={(e) => setInitialBatchNo(e.target.value.toUpperCase())} />
                </Field>
              </>
            )}
            <Field
              label="Cảnh báo trước hạn dùng (ngày)"
              error={fe.errors.expiryWarnDays}
              hint={`0 = theo cài đặt chung (${defaultWarnDays} ngày). Sữa, bánh tươi nên để ít ngày; đồ khô để nhiều hơn`}
            >
              <NumberInput value={form.expiryWarnDays ?? 0} max={365} onChange={(v) => set('expiryWarnDays', v > 0 ? v : null)} />
            </Field>
          </FormGrid>
        )}

        <Checkbox checked={form.isActive} onChange={(v) => set('isActive', v)} label="Đang kinh doanh (hiện khi bán hàng)" />
        <Checkbox checked={!!form.pinned} onChange={(v) => set('pinned', v)} label="Hiện ở lưới Chọn nhanh khi bán (bấm 1 lần là vào giỏ)" />
        {form.trackingMode === 'quantity' && !form.isService && (batchAllowed || form.trackBatches) && (
          <Checkbox
            checked={!!form.trackBatches}
            onChange={(v) => set('trackBatches', v)}
            label="Quản lý theo lô / hạn dùng — nhập kho kèm hạn dùng, bán tự trừ lô hết hạn trước, không bán hàng hết hạn"
          />
        )}

        {(shopType.warranty || specs.length > 0) && (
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
        )}
      </Stack>
    </Modal>
  );
}
