'use client';

import { useState, useTransition } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Select, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_TYPE, type DeviceModel, type DeviceType } from '@/lib/types';
import { saveDeviceModel, type DeviceModelInput } from '../../../actions';

const EMPTY: DeviceModelInput = { type: 'printer_k80', brand: '', model: '', costPrice: 0, salePrice: 0, warrantyMonths: 12, isActive: true };

function ModelModal({ model, onClose }: { model: DeviceModel | null; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState<DeviceModelInput>(model ?? EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<DeviceModelInput>) => setV((x) => ({ ...x, ...patch }));

  const submit = () =>
    start(async () => {
      const { type, brand, model: name, costPrice, salePrice, warrantyMonths, isActive } = v;
      const r = await saveDeviceModel(model?.id ?? null, { type, brand, model: name, costPrice, salePrice, warrantyMonths, isActive });
      if (!r.ok) return setError(r.error);
      toast.success(model ? 'Đã lưu mẫu máy' : 'Đã thêm mẫu máy');
      onClose();
    });

  return (
    <Modal
      title={model ? 'Sửa mẫu máy' : 'Thêm mẫu máy'}
      size="md"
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
          <Button type="submit" variant="primary" loading={pending} disabled={!v.brand.trim() || !v.model.trim()}>
            Lưu
          </Button>
        </>
      }
    >
      {error && (
        <Alert className="mb">
          {error}
        </Alert>
      )}
      <FormGrid>
        <Field label="Loại" full>
          <Select value={v.type} onChange={(e) => set({ type: e.target.value as DeviceType })}>
            {Object.entries(DEVICE_TYPE).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Hãng" required>
          <Input autoFocus value={v.brand} onChange={(e) => set({ brand: e.target.value })} placeholder="Xprinter" />
        </Field>
        <Field label="Mẫu" required>
          <Input value={v.model} onChange={(e) => set({ model: e.target.value })} placeholder="XP-K200L" />
        </Field>
        <Field label="Giá nhập">
          <MoneyInput value={v.costPrice} onChange={(costPrice) => set({ costPrice })} />
        </Field>
        <Field label="Giá bán">
          <MoneyInput value={v.salePrice} onChange={(salePrice) => set({ salePrice })} />
        </Field>
        <Field label="Bảo hành (tháng)">
          <NumberInput value={v.warrantyMonths} min={0} max={120} onChange={(warrantyMonths) => set({ warrantyMonths })} />
        </Field>
      </FormGrid>
    </Modal>
  );
}

export function AddModelButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>
        Thêm mẫu máy
      </Button>
      {open && <ModelModal model={null} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ModelRow({ model }: { model: DeviceModel }) {
  const [open, setOpen] = useState(false);
  return (
    <tr>
      <td>
        <b>
          {model.brand} {model.model}
        </b>
        {!model.isActive && (
          <>
            {' '}
            <Badge tone="neutral">Ngừng bán</Badge>
          </>
        )}
      </td>
      <td>{DEVICE_TYPE[model.type]}</td>
      <td className="num">{formatVnd(model.costPrice)}</td>
      <td className="num" style={{ fontWeight: 600 }}>
        {formatVnd(model.salePrice)}
      </td>
      <td className="num">{model.warrantyMonths} tháng</td>
      <td className="num">{model.inStock}</td>
      <td style={{ width: 48 }}>
        <IconButton icon={Pencil} label="Sửa mẫu máy" size="sm" variant="ghost" onClick={() => setOpen(true)} />
        {open && <ModelModal model={model} onClose={() => setOpen(false)} />}
      </td>
    </tr>
  );
}
