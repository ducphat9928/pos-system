'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Minus, PackageOpen, Plus, Search } from 'lucide-react';
import { Alert, Button, Checkbox, Field, IconButton, Input, Modal, MoneyInput, Stack, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_TYPE, type DeviceModel } from '@/lib/types';
import { sellSupplies } from '../../actions';
import { ModelThumb } from './models/ModelControls';

/** Bán vật tư (giấy in nhiệt, tem, phụ kiện) cho một cửa hàng — chọn số lượng, sửa giá, tạo hoá đơn VietQR. */
export function SellSuppliesButton({ tenantId, models, size = 'md' }: { tenantId: string; models: DeviceModel[]; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Record<string, { qty: number; price: number }>>({});
  const [filter, setFilter] = useState('');
  const [withInvoice, setWithInvoice] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Còn hàng lên trước, hết hàng xuống cuối
  const supplies = models.filter((m) => m.tracking === 'quantity' && m.isActive).sort((a, b) => Number(b.inStock > 0) - Number(a.inStock > 0));
  const shown = supplies.filter((m) => `${m.brand} ${m.model} ${DEVICE_TYPE[m.type]}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const picked = Object.entries(lines).filter(([, l]) => l.qty > 0);
  const total = picked.reduce((s, [, l]) => s + l.qty * l.price, 0);

  const setQty = (m: DeviceModel, qty: number) => {
    setItemsError(null);
    setLines((all) => ({ ...all, [m.id]: { qty: Math.max(0, Math.min(qty, m.inStock)), price: all[m.id]?.price ?? m.salePrice } }));
  };

  const submit = () =>
    start(async () => {
      setError(null);
      if (!picked.length) return setItemsError('Chọn số lượng cho ít nhất một mặt hàng');
      if (picked.length > 30) return setItemsError('Tối đa 30 mặt hàng mỗi lần bán');
      const r = await sellSupplies(
        tenantId,
        picked.map(([modelId, l]) => ({ modelId, qty: l.qty, price: l.price })),
        withInvoice,
        note.trim(),
      );
      if (!r.ok) return setError(r.error);
      setOpen(false);
      setLines({});
      if (r.invoice) {
        toast.success(`Đã tạo hoá đơn ${r.invoice.code}`, `${formatVnd(r.invoice.total)}đ — gửi mã QR cho shop`);
        router.push(`/admin/invoices/${r.invoice.id}`);
      } else {
        toast.success('Đã ghi nhận xuất vật tư', `${formatVnd(r.total)}đ`);
        router.refresh();
      }
    });

  return (
    <>
      <Button size={size === 'sm' ? 'sm' : undefined} variant="secondary" icon={PackageOpen} onClick={() => setOpen(true)}>
        Bán vật tư
      </Button>
      {open && (
        <Modal
          title="Bán vật tư cho cửa hàng"
          subtitle="Giấy in nhiệt, giấy tem, phụ kiện — trừ tồn kho, tạo hoá đơn VietQR"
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
              <Button type="submit" variant="primary" icon={PackageOpen} loading={pending} disabled={!supplies.length}>
                Bán {picked.length} mặt hàng · {formatVnd(total)}đ
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            {supplies.length === 0 ? (
              <Alert tone="info">Chưa có vật tư đang kinh doanh — thêm ở Thiết bị → Danh mục hàng.</Alert>
            ) : (
              <>
                <Input icon={Search} placeholder="Lọc vật tư…" value={filter} onChange={(e) => setFilter(e.target.value)} />
                <div className="supply-pick">
                  {shown.map((m) => {
                    const l = lines[m.id];
                    const qty = l?.qty ?? 0;
                    return (
                      <div key={m.id} className={`supply-pick__row${qty ? ' supply-pick__row--on' : ''}`}>
                        <ModelThumb model={m} size={48} />
                        <div className="supply-pick__info">
                          <b>
                            {m.brand} {m.model}
                          </b>
                          <span className={m.inStock ? 'muted' : 'text-danger'}>
                            {formatVnd(m.salePrice)}đ / {m.unit} · tồn {m.inStock} {m.unit}
                          </span>
                        </div>
                        <div className="supply-pick__qty">
                          <IconButton icon={Minus} label="Bớt" size="sm" variant="ghost" onClick={() => setQty(m, qty - 1)} disabled={!qty} />
                          <input
                            className="ui-input supply-pick__num"
                            inputMode="numeric"
                            value={qty || ''}
                            placeholder="0"
                            onChange={(e) => setQty(m, Number(e.target.value.replace(/\D/g, '')) || 0)}
                            aria-label={`Số ${m.unit}`}
                          />
                          <IconButton icon={Plus} label="Thêm" size="sm" variant="ghost" onClick={() => setQty(m, qty + 1)} disabled={qty >= m.inStock} />
                        </div>
                        <div className="supply-pick__price">
                          {qty > 0 && (
                            <MoneyInput
                              value={l?.price ?? m.salePrice}
                              onChange={(price) => setLines((all) => ({ ...all, [m.id]: { qty, price } }))}
                              aria-label="Đơn giá"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {itemsError && <span className="ui-field__error">{itemsError}</span>}
              </>
            )}
            <Field label="Ghi chú hoá đơn">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Giao kèm lần lắp đặt, giao tận nơi…" />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
