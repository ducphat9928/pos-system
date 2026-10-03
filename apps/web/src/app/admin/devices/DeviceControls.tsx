'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { PackagePlus, Search, ShoppingBag } from 'lucide-react';
import { Alert, Button, Checkbox, Field, Input, Modal, MoneyInput, Select, Stack, Textarea, useDebouncedValue, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_STATUS, DEVICE_TYPE, type Device, type DeviceModel, type DeviceStatus } from '@/lib/types';
import { sellDevices, stockDevices } from '../../actions';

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

/** Nhập kho: chọn mẫu máy, quét / dán serial (mỗi dòng một serial). */
export function StockDevicesButton({ models }: { models: DeviceModel[] }) {
  const toast = useToast();
  const active = models.filter((m) => m.isActive);
  const [open, setOpen] = useState(false);
  const [modelId, setModelId] = useState(active[0]?.id ?? '');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const serials = useMemo(() => [...new Set(text.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))], [text]);

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await stockDevices(modelId, serials, note);
      if (!r.ok) return setError(r.error);
      toast.success(`Đã nhập kho ${r.created} máy`);
      setOpen(false);
      setText('');
      setNote('');
    });

  return (
    <>
      <Button icon={PackagePlus} onClick={() => setOpen(true)} disabled={!active.length} title={active.length ? undefined : 'Tạo mẫu máy trước'}>
        Nhập kho
      </Button>
      {open && (
        <Modal
          title="Nhập kho thiết bị"
          subtitle="Quét serial liên tục — mỗi lần quét máy quét tự xuống dòng"
          size="md"
          dismissable={false}
          onClose={() => setOpen(false)}
          onSubmit={submit}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" icon={PackagePlus} loading={pending} disabled={!serials.length || !modelId}>
                Nhập {serials.length} máy
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            <Field label="Mẫu máy">
              <Select value={modelId} onChange={(e) => setModelId(e.target.value)}>
                {active.map((m) => (
                  <option key={m.id} value={m.id}>
                    {modelLabel(m)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`Serial (${serials.length})`} hint="Mỗi dòng một serial; trùng trong danh sách tự bỏ">
              <Textarea autoFocus rows={8} className="mono" value={text} onChange={(e) => setText(e.target.value)} placeholder={'XPK200L0001\nXPK200L0002'} />
            </Field>
            <Field label="Ghi chú (lô hàng, nhà cung cấp…)">
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </Stack>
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
  const [pending, start] = useTransition();
  const sale = (d: Device) => models.find((m) => m.id === d.modelId)?.salePrice ?? 0;
  const shown = stock.filter((d) => `${d.serial} ${d.brand} ${d.model}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const total = Object.values(picked).reduce((s, v) => s + v, 0);

  const submit = () =>
    start(async () => {
      setError(null);
      const items = Object.entries(picked).map(([deviceId, price]) => ({ deviceId, price }));
      const r = await sellDevices(tenantId, items, withInvoice, note);
      if (!r.ok) return setError(r.error);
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
              <Button type="submit" variant="primary" icon={ShoppingBag} loading={pending} disabled={!tenantId || !Object.keys(picked).length}>
                Bán {Object.keys(picked).length} máy · {formatVnd(total)}đ
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            {!fixedTenant && (
              <Field label="Cửa hàng">
                <Select value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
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
                          onChange={(v) =>
                            setPicked((p) => {
                              const next = { ...p };
                              if (v) next[d.id] = sale(d);
                              else delete next[d.id];
                              return next;
                            })
                          }
                          label={
                            <span>
                              <b className="mono">{d.serial}</b>{' '}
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
              </>
            )}
            <Field label="Ghi chú hoá đơn">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lắp đặt ngày…, kỹ thuật viên…" />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
