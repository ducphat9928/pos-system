'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { PackagePlus, ScanBarcode, Search, ShoppingBag } from 'lucide-react';
import { isTempSerial } from '@pos/shared-types';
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
  Segmented,
  Select,
  Stack,
  Textarea,
  useDebouncedValue,
  useFieldErrors,
  useToast,
} from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_STATUS, DEVICE_TYPE, type Device, type DeviceModel, type DeviceStatus } from '@/lib/types';
import { SerialText } from '@/components/SerialText';
import { sellDevices, setDeviceSerial, stockDevices } from '../../actions';

/** Bộ lọc ghi vào URL (?status=&search=) — trang server tự tải lại. */
export function DeviceFilters({ status, search }: { status: DeviceStatus | ''; search: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(search);
  const debounced = useDebouncedValue(text.trim(), 300);
  const [, start] = useTransition();

  const go = (next: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    const s = next.status ?? status;
    const q = next.search ?? debounced;
    if (s) qs.set('status', s);
    if (q) qs.set('search', q);
    start(() => router.replace(qs.size ? `${pathname}?${qs}` : pathname));
  };

  useEffect(() => {
    if (debounced !== search.trim()) go({ search: debounced });
  }, [debounced]);

  return (
    <div className="toolbar">
      <div style={{ flex: 1 }}>
        <Input icon={Search} placeholder="Tìm theo serial, hãng, mẫu máy…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div style={{ width: 220 }}>
        <Select value={status} onChange={(e) => go({ status: e.target.value })}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(DEVICE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

const modelLabel = (m: Pick<DeviceModel, 'brand' | 'model' | 'type'>) => `${m.brand} ${m.model} · ${DEVICE_TYPE[m.type]}`;

/**
 * Nhập kho máy: theo số lượng (mặc định — mỗi máy được cấp mã tạm, điền serial thật khi lắp / bán)
 * hoặc quét / dán serial (mỗi dòng một serial).
 * modelId: mở từ thẻ mặt hàng → chọn sẵn mẫu máy, nút dạng icon.
 */
export function StockDevicesButton({ models, modelId: fixedModel }: { models: DeviceModel[]; modelId?: string }) {
  const toast = useToast();
  const router = useRouter();
  const active = models.filter((m) => m.isActive && m.tracking === 'serial');
  const [open, setOpen] = useState(false);
  const [modelId, setModelId] = useState(fixedModel ?? active[0]?.id ?? '');
  const [mode, setMode] = useState<'qty' | 'serial'>('qty');
  const [qty, setQty] = useState(1);
  const model = models.find((m) => m.id === modelId);
  const [cost, setCost] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'modelId' | 'qty' | 'serials' | 'costPrice' | 'note'>();
  const [pending, start] = useTransition();
  const serials = useMemo(() => [...new Set(text.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))], [text]);
  const count = mode === 'qty' ? qty : serials.length;
  const unitCost = cost ?? model?.costPrice ?? 0;

  const submit = () =>
    start(async () => {
      setError(null);
      const short = serials.find((s) => s.length < 3);
      const ok = fe.check({
        modelId: !modelId && 'Chọn mẫu máy',
        qty: mode === 'qty' && (qty < 1 || qty > 500) && 'Số lượng từ 1 đến 500 máy',
        serials:
          mode === 'serial' &&
          (!serials.length ? 'Nhập ít nhất một serial' : serials.length > 500 ? 'Tối đa 500 serial mỗi lần' : short && `Serial quá ngắn: ${short}`),
      });
      if (!ok) return;
      const r = await stockDevices(modelId, mode === 'qty' ? { qty } : { serials }, cost, note);
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(`Đã nhập kho ${r.created} máy`, mode === 'qty' ? 'Máy chưa có serial — điền serial thật khi lắp / bán' : undefined);
      setOpen(false);
      setText('');
      setNote('');
      setQty(1);
      router.refresh();
    });

  return (
    <>
      {fixedModel ? (
        <IconButton icon={PackagePlus} label="Nhập kho" size="sm" variant="ghost" onClick={() => setOpen(true)} />
      ) : (
        <Button icon={PackagePlus} onClick={() => setOpen(true)} disabled={!active.length} title={active.length ? undefined : 'Tạo mẫu máy trước'}>
          Nhập kho
        </Button>
      )}
      {open && (
        <Modal
          title="Nhập kho thiết bị"
          subtitle={mode === 'qty' ? 'Nhập theo số lượng — mỗi máy được cấp mã tạm, điền serial thật sau' : 'Quét serial liên tục — mỗi lần quét máy quét tự xuống dòng'}
          size="md"
          dismissable={false}
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" icon={PackagePlus} loading={pending}>
                Nhập {count} máy · {formatVnd(count * unitCost)}đ
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            <Field label="Mẫu máy" required error={fe.errors.modelId}>
              <Select
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  fe.clear('modelId');
                }}
                disabled={!!fixedModel}
              >
                {(fixedModel ? models.filter((m) => m.id === fixedModel) : active).map((m) => (
                  <option key={m.id} value={m.id}>
                    {modelLabel(m)} · tồn {m.inStock}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="ui-field">
              <span className="ui-field__label">Cách nhập</span>
              <Segmented
                value={mode}
                onChange={(m) => {
                  setMode(m);
                  fe.clear('qty', 'serials');
                }}
                items={[
                  { id: 'qty', label: 'Theo số lượng' },
                  { id: 'serial', label: 'Theo serial' },
                ]}
              />
            </div>
            {mode === 'qty' ? (
              <FormGrid>
                <Field label="Số lượng (máy)" required error={fe.errors.qty} hint="Tối đa 500 máy mỗi lần">
                  <NumberInput
                    autoFocus
                    value={qty}
                    min={1}
                    max={500}
                    onChange={(v) => {
                      setQty(Math.min(500, v));
                      fe.clear('qty');
                    }}
                  />
                </Field>
                <Field label="Giá nhập / máy" error={fe.errors.costPrice}>
                  <MoneyInput value={unitCost} onChange={setCost} />
                </Field>
              </FormGrid>
            ) : (
              <>
                <Field label={`Serial (${serials.length})`} required error={fe.errors.serials} hint="Mỗi dòng một serial; trùng trong danh sách tự bỏ">
                  <Textarea
                    autoFocus
                    rows={8}
                    className="mono"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      fe.clear('serials');
                    }}
                    placeholder={'XPK200L0001\nXPK200L0002'}
                  />
                </Field>
                <Field label="Giá nhập / máy" error={fe.errors.costPrice}>
                  <MoneyInput value={unitCost} onChange={setCost} />
                </Field>
              </>
            )}
            <Field label="Ghi chú (lô hàng, nhà cung cấp…)" error={fe.errors.note}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}

/** Đổi mã tạm (máy nhập theo số lượng) / serial nhập sai sang serial thật — Admin và kỹ thuật viên. */
export function EditSerialButton({ device, block }: { device: Pick<Device, 'id' | 'serial'>; block?: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const temp = isTempSerial(device.serial);
  const [open, setOpen] = useState(false);
  const [serial, setSerial] = useState(temp ? '' : device.serial);
  const [error, setError] = useState<string | null>(null);
  const [serialError, setSerialError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      if (serial.trim().length < 3) return setSerialError(serial.trim() ? 'Serial quá ngắn (ít nhất 3 ký tự)' : 'Nhập serial');
      const r = await setDeviceSerial(device.id, serial.trim());
      if (!r.ok) {
        setSerialError(r.fields?.serial ?? null);
        return setError(r.error);
      }
      toast.success('Đã lưu serial', r.serial);
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <Button icon={ScanBarcode} variant={temp ? 'primary' : 'secondary'} block={block} onClick={() => setOpen(true)}>
        {temp ? 'Điền serial' : 'Sửa serial'}
      </Button>
      {open && (
        <Modal
          title={temp ? 'Điền serial thật' : 'Sửa serial'}
          subtitle={`Mã hiện tại: ${device.serial}`}
          size="sm"
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <Button type="submit" variant="primary" block loading={pending}>
              Lưu serial
            </Button>
          }
        >
          {error && <Alert className="mb">{error}</Alert>}
          <Field label="Serial trên tem máy" required error={serialError} hint="Quét mã vạch serial hoặc gõ tay">
            <Input
              autoFocus
              className="mono"
              value={serial}
              onChange={(e) => {
                setSerial(e.target.value.toUpperCase());
                setSerialError(null);
              }}
            />
          </Field>
        </Modal>
      )}
    </>
  );
}

interface SellProps {
  /** Máy trong kho có thể bán. */
  stock: Device[];
  models: DeviceModel[];
  tenants: { id: string; name: string; code: string }[];
  /** Mở từ trang cửa hàng → chọn sẵn shop. */
  tenantId?: string;
  size?: 'sm' | 'md';
}

/** Bán máy cho shop: chọn máy trong kho, sửa giá từng máy, tạo hoá đơn VietQR. */
export function SellDevicesButton({ stock, models, tenants, tenantId: fixedTenant, size = 'md' }: SellProps) {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tenantId, setTenantId] = useState(fixedTenant ?? '');
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState('');
  const [withInvoice, setWithInvoice] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'tenantId' | 'items' | 'note'>();
  const [pending, start] = useTransition();
  const sale = (d: Device) => models.find((m) => m.id === d.modelId)?.salePrice ?? 0;
  const shown = stock.filter((d) => `${d.serial} ${d.brand} ${d.model}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const total = Object.values(picked).reduce((s, v) => s + v, 0);

  const submit = () =>
    start(async () => {
      setError(null);
      const items = Object.entries(picked).map(([deviceId, price]) => ({ deviceId, price }));
      const ok = fe.check({
        tenantId: !tenantId && 'Chọn cửa hàng',
        items: !items.length ? 'Chọn ít nhất một máy' : items.length > 50 && 'Tối đa 50 máy mỗi lần bán',
      });
      if (!ok) return;
      const r = await sellDevices(tenantId, items, withInvoice, note);
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      setOpen(false);
      setPicked({});
      if (r.invoice) {
        toast.success(`Đã tạo hoá đơn ${r.invoice.code}`, `${formatVnd(r.invoice.total)}đ — gửi mã QR cho shop`);
        router.push(`/admin/invoices/${r.invoice.id}`);
      } else toast.success(`Đã ghi nhận bán ${items.length} máy`);
    });

  return (
    <>
      <Button size={size === 'sm' ? 'sm' : undefined} variant="primary" icon={ShoppingBag} onClick={() => setOpen(true)}>
        Bán máy
      </Button>
      {open && (
        <Modal
          title="Bán thiết bị cho cửa hàng"
          subtitle="Bán đứt — máy thuộc về shop, bảo hành theo mẫu máy"
          size="lg"
          dismissable={false}
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <>
              <Checkbox checked={withInvoice} onChange={setWithInvoice} label="Tạo hoá đơn VietQR" />
              <span className="spacer" />
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" icon={ShoppingBag} loading={pending} disabled={!stock.length}>
                Bán {Object.keys(picked).length} máy · {formatVnd(total)}đ
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            {!fixedTenant && (
              <Field label="Cửa hàng" required error={fe.errors.tenantId}>
                <Select
                  value={tenantId}
                  onChange={(e) => {
                    setTenantId(e.target.value);
                    fe.clear('tenantId');
                  }}
                >
                  <option value="">— Chọn cửa hàng —</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {stock.length === 0 ? (
              <Alert tone="info">Kho đang trống — nhập kho trước khi bán.</Alert>
            ) : (
              <>
                <Input icon={Search} placeholder="Lọc theo serial / mẫu máy…" value={filter} onChange={(e) => setFilter(e.target.value)} />
                <div className="pick-list">
                  {shown.map((d) => {
                    const on = d.id in picked;
                    return (
                      <div key={d.id} className="pick-list__row">
                        <Checkbox
                          checked={on}
                          onChange={(v) => {
                            fe.clear('items');
                            setPicked((p) => {
                              const next = { ...p };
                              if (v) next[d.id] = sale(d);
                              else delete next[d.id];
                              return next;
                            });
                          }}
                          label={
                            <span>
                              <b className="mono">
                                <SerialText serial={d.serial} />
                              </b>{' '}
                              <span className="muted">
                                {d.brand} {d.model}
                              </span>
                            </span>
                          }
                        />
                        {on && (
                          <div style={{ width: 160 }}>
                            <MoneyInput value={picked[d.id] ?? 0} onChange={(v) => setPicked((p) => ({ ...p, [d.id]: v }))} aria-label="Giá bán" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {fe.errors.items && <span className="ui-field__error">{fe.errors.items}</span>}
              </>
            )}
            <Field label="Ghi chú hoá đơn" error={fe.errors.note}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lắp đặt ngày…, kỹ thuật viên…" />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
