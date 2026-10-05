'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Box,
  Cable,
  Camera,
  CreditCard,
  Monitor,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  ScanBarcode,
  ScrollText,
  Speaker,
  Tag,
  Tags,
  type LucideIcon,
} from 'lucide-react';
import { Alert, Button, Checkbox, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Select, Textarea, useFieldErrors, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_TYPE, SUPPLY_TYPES, type DeviceModel, type DeviceType } from '@/lib/types';
import { saveDeviceModel, stockSupply, type DeviceModelInput } from '../../../actions';

export const TYPE_ICON: Record<DeviceType, LucideIcon> = {
  printer_k80: Printer,
  printer_label: Tag,
  scanner: ScanBarcode,
  cash_drawer: CreditCard,
  pos_pc: Monitor,
  display: Monitor,
  iot: Speaker,
  other: Box,
  paper: ScrollText,
  label_paper: Tags,
  accessory: Cable,
};

export const modelImageUrl = (file: string) => `/api/device-models/image/${encodeURIComponent(file)}`;

/** Ảnh mặt hàng, chưa có ảnh thì icon theo loại. */
export function ModelThumb({ model, size = 56 }: { model: Pick<DeviceModel, 'image' | 'type' | 'brand' | 'model'>; size?: number }) {
  const Icon = TYPE_ICON[model.type] ?? Box;
  return (
    <span className="model-thumb" style={{ width: size, height: size }}>
      {model.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh sau proxy có cookie, không qua next/image
        <img src={modelImageUrl(model.image)} alt={`${model.brand} ${model.model}`} loading="lazy" />
      ) : (
        <Icon size={Math.round(size * 0.42)} />
      )}
    </span>
  );
}

const MAX_SIDE = 800;

/** Thu nhỏ ảnh còn ≤ 800px WebP (~30–80 KB) trước khi gửi. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh'))), 'image/webp', 0.85));
}

async function uploadModelImage(modelId: string, file: File): Promise<void> {
  const res = await fetch(`/api/device-models/${modelId}/image`, { method: 'POST', headers: { 'content-type': 'image/webp' }, body: await shrink(file) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Lỗi tải ảnh ${res.status}`);
}

const EMPTY: DeviceModelInput = {
  type: 'printer_k80',
  brand: '',
  model: '',
  costPrice: 0,
  salePrice: 0,
  warrantyMonths: 12,
  isActive: true,
  tracking: 'serial',
  unit: 'cái',
  description: null,
};

function ModelModal({ model, onClose }: { model: DeviceModel | null; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<DeviceModelInput>(
    model
      ? {
          type: model.type,
          brand: model.brand,
          model: model.model,
          costPrice: model.costPrice,
          salePrice: model.salePrice,
          warrantyMonths: model.warrantyMonths,
          isActive: model.isActive,
          tracking: model.tracking,
          unit: model.unit,
          description: model.description,
        }
      : EMPTY,
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(model?.image ? modelImageUrl(model.image) : null);
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<keyof DeviceModelInput>();
  const [pending, start] = useTransition();
  const set = (patch: Partial<DeviceModelInput>) => {
    setV((x) => ({ ...x, ...patch }));
    fe.clear(...(Object.keys(patch) as (keyof DeviceModelInput)[]));
  };
  const supply = v.tracking === 'quantity';
  const margin = v.salePrice - v.costPrice;

  const pickType = (type: DeviceType) => {
    const toSupply = SUPPLY_TYPES.includes(type);
    // Mặt hàng mới: loại vật tư → tính theo số lượng, giấy tính theo cuộn; máy → theo serial, bảo hành 12 tháng
    if (!model)
      set({
        type,
        tracking: toSupply ? 'quantity' : 'serial',
        unit: type === 'paper' || type === 'label_paper' ? 'cuộn' : 'cái',
        warrantyMonths: toSupply ? 0 : 12,
      });
    else set({ type });
  };

  const submit = () =>
    start(async () => {
      setError(null);
      const ok = fe.check({
        brand: !v.brand.trim() && 'Nhập hãng',
        model: !v.model.trim() && 'Nhập tên mặt hàng',
        unit: !v.unit.trim() && 'Nhập đơn vị',
        warrantyMonths: (v.warrantyMonths < 0 || v.warrantyMonths > 120) && 'Bảo hành từ 0 đến 120 tháng',
      });
      if (!ok) return;
      const r = await saveDeviceModel(model?.id ?? null, { ...v, description: v.description?.trim() || null });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      if (file) {
        try {
          await uploadModelImage(r.id, file);
        } catch (err) {
          return setError(`Đã lưu mặt hàng nhưng chưa lưu được ảnh: ${(err as Error).message}`);
        }
      }
      toast.success(model ? 'Đã lưu mặt hàng' : 'Đã thêm mặt hàng');
      router.refresh();
      onClose();
    });

  return (
    <Modal
      title={model ? 'Sửa mặt hàng' : 'Thêm mặt hàng'}
      subtitle="Thiết bị bán theo serial, vật tư (giấy in, tem, phụ kiện) bán theo số lượng"
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Checkbox checked={v.isActive} onChange={(isActive) => set({ isActive })} label="Đang kinh doanh" />
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            Lưu
          </Button>
        </>
      }
    >
      {error && <Alert className="mb">{error}</Alert>}
      <div className="model-form">
        <div className="model-form__image">
          <button type="button" className="model-photo" onClick={() => fileInput.current?.click()} title="Chọn ảnh">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- xem trước ảnh vừa chọn (blob:) / ảnh qua proxy
              <img src={preview} alt="" />
            ) : (
              <span className="model-photo__empty">
                <Camera size={26} />
                Thêm ảnh
              </span>
            )}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setFile(f);
              setPreview(URL.createObjectURL(f));
            }}
          />
          {preview && (
            <Button size="sm" variant="ghost" onClick={() => fileInput.current?.click()}>
              Đổi ảnh
            </Button>
          )}
        </div>
        <FormGrid>
          <Field label="Loại" error={fe.errors.type}>
            <Select value={v.type} onChange={(e) => pickType(e.target.value as DeviceType)}>
              <optgroup label="Thiết bị">
                {(Object.keys(DEVICE_TYPE) as DeviceType[])
                  .filter((k) => !SUPPLY_TYPES.includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {DEVICE_TYPE[k]}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Vật tư">
                {SUPPLY_TYPES.map((k) => (
                  <option key={k} value={k}>
                    {DEVICE_TYPE[k]}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>
          <Field label="Tính kho" error={fe.errors.tracking} hint={model ? 'Chỉ đổi được khi chưa nhập / bán' : undefined}>
            <Select value={v.tracking} onChange={(e) => set({ tracking: e.target.value as DeviceModelInput['tracking'] })}>
              <option value="serial">Theo serial (từng máy, có bảo hành)</option>
              <option value="quantity">Theo số lượng (vật tư)</option>
            </Select>
          </Field>
          <Field label="Hãng" required error={fe.errors.brand}>
            <Input autoFocus value={v.brand} onChange={(e) => set({ brand: e.target.value })} placeholder={supply ? 'VD: Hanel' : 'VD: Xprinter'} />
          </Field>
          <Field label="Tên mặt hàng" required error={fe.errors.model}>
            <Input value={v.model} onChange={(e) => set({ model: e.target.value })} placeholder={supply ? 'VD: Giấy K80 Ø45mm' : 'VD: XP-K200L'} />
          </Field>
          <Field label="Giá nhập" error={fe.errors.costPrice}>
            <MoneyInput value={v.costPrice} onChange={(costPrice) => set({ costPrice })} />
          </Field>
          <Field
            label="Giá bán"
            error={fe.errors.salePrice}
            hint={
              v.salePrice > 0
                ? `Lãi ${formatVnd(margin)}đ / ${v.unit || 'cái'}${v.costPrice > 0 ? ` (${Math.round((margin / v.costPrice) * 100)}%)` : ''}`
                : undefined
            }
          >
            <MoneyInput value={v.salePrice} onChange={(salePrice) => set({ salePrice })} />
          </Field>
          <Field label="Đơn vị" required error={fe.errors.unit}>
            <Input value={v.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="cái, cuộn, hộp…" />
          </Field>
          <Field label="Bảo hành (tháng)" error={fe.errors.warrantyMonths}>
            <NumberInput value={v.warrantyMonths} min={0} max={120} onChange={(warrantyMonths) => set({ warrantyMonths })} />
          </Field>
          <Field label="Mô tả" full error={fe.errors.description}>
            <Textarea
              rows={2}
              value={v.description ?? ''}
              onChange={(e) => set({ description: e.target.value || null })}
              placeholder="Kích thước, cổng kết nối, quy cách đóng gói…"
            />
          </Field>
        </FormGrid>
      </div>
    </Modal>
  );
}

export function AddModelButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>
        Thêm mặt hàng
      </Button>
      {open && <ModelModal model={null} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EditModelButton({ model }: { model: DeviceModel }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton icon={Pencil} label="Sửa mặt hàng" size="sm" variant="ghost" onClick={() => setOpen(true)} />
      {open && <ModelModal model={model} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Nhập kho vật tư theo số lượng. */
export function StockSupplyButton({ model }: { model: DeviceModel }) {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(10);
  const [cost, setCost] = useState(model.costPrice);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'qty' | 'costPrice' | 'note'>();
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      if (!fe.check({ qty: (qty < 1 || qty > 100_000) && 'Số lượng từ 1 đến 100.000' })) return;
      const r = await stockSupply(model.id, qty, cost, note.trim());
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(`Đã nhập ${qty} ${model.unit}`, `${model.brand} ${model.model} · tồn ${r.stockQty}`);
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <IconButton icon={PackagePlus} label="Nhập kho" size="sm" variant="ghost" onClick={() => setOpen(true)} />
      {open && (
        <Modal
          title="Nhập kho vật tư"
          subtitle={`${model.brand} ${model.model} · đang tồn ${model.inStock} ${model.unit}`}
          size="sm"
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <Button type="submit" variant="primary" block loading={pending}>
              Nhập {qty} {model.unit} · {formatVnd(qty * cost)}đ
            </Button>
          }
        >
          {error && <Alert className="mb">{error}</Alert>}
          <FormGrid>
            <Field label={`Số lượng (${model.unit})`} required error={fe.errors.qty}>
              <NumberInput
                autoFocus
                value={qty}
                min={1}
                max={100000}
                onChange={(n) => {
                  setQty(n);
                  fe.clear('qty');
                }}
              />
            </Field>
            <Field label="Giá nhập / đơn vị" error={fe.errors.costPrice}>
              <MoneyInput value={cost} onChange={setCost} />
            </Field>
            <Field label="Ghi chú" full error={fe.errors.note}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nhà cung cấp, số phiếu…" />
            </Field>
          </FormGrid>
        </Modal>
      )}
    </>
  );
}
