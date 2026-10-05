import { useEffect, useMemo, useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { OrderDetail, ReturnableItem, ReturnInput } from '@shared/ipc';
import { Alert, Button, Checkbox, Field, FormGrid, Input, Modal, MoneyInput, NumberInput, Select, Stack, TableWrap, formatVnd, useFieldErrors, useToast } from '@pos/ui';

/** Trả hàng một phần / toàn bộ cho đơn đã thanh toán. Đổi hàng = trả hàng rồi bán đơn mới. */
export function ReturnModal({ detail, onClose, onDone }: { detail: OrderDetail; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<ReturnableItem[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [refundEdited, setRefundEdited] = useState<number | null>(null);
  const [method, setMethod] = useState<ReturnInput['refundMethod']>('cash');
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'items' | 'refund'>();

  useEffect(() => {
    void window.pos.returns.returnable(detail.order.id).then((list) => {
      setItems(list);
      setQty(Object.fromEntries(list.map((i) => [i.orderItemId, 0])));
    });
  }, [detail.order.id]);

  const suggested = useMemo(() => items.reduce((s, i) => s + (qty[i.orderItemId] ?? 0) * i.unitRefund, 0), [items, qty]);
  const refund = method === 'none' ? 0 : (refundEdited ?? suggested);
  const count = Object.values(qty).reduce((s, n) => s + n, 0);

  const submit = async () => {
    setError(null);
    if (!fe.check({ items: count === 0 && 'Nhập số lượng trả cho ít nhất một sản phẩm' })) return;
    setSaving(true);
    try {
      const lines = items.filter((i) => (qty[i.orderItemId] ?? 0) > 0);
      // Tiền hoàn đã sửa tay → chia theo tỉ lệ gợi ý cho từng dòng (dòng cuối nhận phần lẻ)
      let left = refund;
      const payload = lines.map((i, idx) => {
        const base = (qty[i.orderItemId] ?? 0) * i.unitRefund;
        const amount = idx === lines.length - 1 ? left : suggested > 0 ? Math.round((base / suggested) * refund) : 0;
        left -= amount;
        return { orderItemId: i.orderItemId, qty: qty[i.orderItemId] ?? 0, refundAmount: amount };
      });
      const r = await window.pos.returns.create({ orderId: detail.order.id, items: payload, refundMethod: method, restock, reason });
      toast.success(`Đã tạo phiếu trả ${r.code}`, r.refundAmount ? `Hoàn ${formatVnd(r.refundAmount)} ₫` : undefined);
      onDone();
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Tiền hoàn/.test(msg)) fe.setErrors({ refund: msg });
      else if (/trả được|Chọn ít nhất/.test(msg)) fe.setErrors({ items: msg });
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={
        <span className="row">
          <Undo2 size={18} /> Trả hàng · <span className="mono">{detail.order.code}</span>
        </span>
      }
      subtitle="Chọn số lượng trả từng dòng. Đổi hàng: trả hàng rồi bán đơn mới."
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={Undo2} loading={saving}>
            Trả {count} sản phẩm{refund > 0 ? ` · hoàn ${formatVnd(refund)} ₫` : ''}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        <TableWrap maxHeight={300}>
          <table className="ui-table ui-table--compact">
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th className="num">Đã bán</th>
                <th className="num">Đã trả</th>
                <th className="num" style={{ width: 110 }}>
                  Trả lần này
                </th>
                <th className="num">Hoàn / cái</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const max = i.soldQty - i.returnedQty;
                return (
                  <tr key={i.orderItemId} className={max === 0 ? 'is-dim' : undefined}>
                    <td>
                      {i.productName}
                      {i.serialNumber && <div className="muted mono" style={{ fontSize: 12 }}>S/N {i.serialNumber}</div>}
                    </td>
                    <td className="num">{i.soldQty}</td>
                    <td className="num">{i.returnedQty || '—'}</td>
                    <td>
                      <NumberInput
                        size="sm"
                        min={0}
                        max={max}
                        disabled={max === 0}
                        value={qty[i.orderItemId] ?? 0}
                        onChange={(v) => {
                          setRefundEdited(null);
                          fe.clear('items', 'refund');
                          setQty({ ...qty, [i.orderItemId]: Math.min(Math.max(0, v), max) });
                        }}
                      />
                    </td>
                    <td className="num">{formatVnd(i.unitRefund)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        {fe.errors.items && <span className="ui-field__error">{fe.errors.items}</span>}
        <FormGrid>
          <Field label="Hoàn tiền">
            <Select value={method} onChange={(e) => {
                setMethod(e.target.value as ReturnInput['refundMethod']);
                fe.clear('refund');
              }}
            >
              <option value="cash">Tiền mặt</option>
              <option value="bank">Chuyển khoản</option>
              <option value="none">Không hoàn tiền</option>
            </Select>
          </Field>
          <Field label="Số tiền hoàn" error={fe.errors.refund} hint={method === 'none' ? undefined : `Gợi ý ${formatVnd(suggested)} ₫ (đã chia giảm giá cả đơn) — sửa được`}>
            <MoneyInput
              value={refund}
              disabled={method === 'none'}
              onChange={(v) => {
                setRefundEdited(v);
                fe.clear('refund');
              }}
            />
          </Field>
          <Field label="Lý do" full>
            <Input value={reason} placeholder="VD: khách đổi ý, lỗi kỹ thuật, đổi sang mẫu khác…" onChange={(e) => setReason(e.target.value)} />
          </Field>
        </FormGrid>
        <Checkbox
          checked={restock}
          onChange={setRestock}
          label={restock ? 'Nhập lại kho (hàng còn bán được — serial về "trong kho")' : 'Không nhập lại kho (hàng lỗi — serial chuyển "khách trả")'}
        />
        {method !== 'none' && refund > 0 && <Alert tone="info">Tiền hoàn được ghi phiếu chi "Hoàn tiền trả hàng" trong Thu chi và trừ vào doanh thu ngày hôm nay.</Alert>}
      </Stack>
    </Modal>
  );
}
