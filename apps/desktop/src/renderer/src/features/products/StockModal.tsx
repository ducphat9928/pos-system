import { useCallback, useEffect, useState } from 'react';
import { History, PackagePlus } from 'lucide-react';
import type { Product, ProductSerial, SerialStatus, StockMovement } from '@pos/shared-types';
import type { BatchStock } from '@shared/ipc';
import { ADJUST_REASON_LABEL, formatDateTime, MOVEMENT_LABEL, SERIAL_STATUS_LABEL } from '../../lib/format';
import { formatVnd } from '@pos/ui';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  FormGrid,
  Input,
  Modal,
  MoneyInput,
  NumberInput,
  Stack,
  TableWrap,
  Tabs,
  Textarea,
  useFieldErrors,
  useToast,
  type Tone,
} from '@pos/ui';

interface Props {
  product: Product;
  onClose: () => void;
  /** Gọi sau khi nhập kho thành công để trang danh sách tải lại tồn kho. */
  onChanged: () => void;
}

type Tab = 'history' | 'serials' | 'batches';

/** YYYY-MM-DD → dd/mm/yyyy */
export const formatExpiry = (d: string) => d.split('-').reverse().join('/');
/** Số ngày từ hôm nay tới hạn dùng (âm = đã hết hạn). */
export function daysToExpiry(d: string): number {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.parse(`${d}T00:00:00Z`) - today) / 86_400_000);
}
/** warnDays = số ngày cảnh báo của sản phẩm / shop (mặc định 30). */
export function expiryBadge(d: string, warnDays = 30): { tone: Tone; label: string } {
  const n = daysToExpiry(d);
  if (n < 0) return { tone: 'danger', label: `Hết hạn ${-n} ngày` };
  if (n <= warnDays) return { tone: 'warning', label: n === 0 ? 'Hết hạn hôm nay' : `Còn ${n} ngày` };
  return { tone: 'success', label: `Còn ${n} ngày` };
}

const SERIAL_TONE: Record<SerialStatus, Tone> = {
  in_stock: 'success',
  sold: 'neutral',
  warranty: 'warning',
  returned: 'primary',
  defective: 'danger',
  lost: 'danger',
};

/** Tách danh sách serial dán/quét vào: mỗi dòng, dấu phẩy hoặc dấu chấm phẩy là một serial. */
const splitSerials = (text: string) =>
  text
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

export function StockModal({ product: initial, onClose, onChanged }: Props) {
  const toast = useToast();
  const [product, setProduct] = useState(initial);
  const isSerial = product.trackingMode === 'serial';
  const isBatch = product.trackBatches;
  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState('');
  const [batches, setBatches] = useState<BatchStock[]>([]);
  const [qty, setQty] = useState(1);
  const [serialText, setSerialText] = useState('');
  const [unitCost, setUnitCost] = useState(product.costPrice);
  const [updateCost, setUpdateCost] = useState(false);
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<Tab>(isSerial ? 'serials' : product.trackBatches ? 'batches' : 'history');
  const [history, setHistory] = useState<StockMovement[]>([]);
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'qty' | 'serials' | 'unitCost' | 'expiry'>();

  const serialCount = splitSerials(serialText).length;
  const receiveCount = isSerial ? serialCount : qty;
  const inStock = serials.filter((s) => s.status === 'in_stock').length;

  const loadLists = useCallback(async () => {
    const [h, s, b] = await Promise.all([
      window.pos.stock.history(product.id, 50),
      isSerial ? window.pos.stock.listSerials(product.id) : Promise.resolve([]),
      isBatch ? window.pos.stock.listBatches(product.id) : Promise.resolve([]),
    ]);
    setHistory(h);
    setSerials(s);
    setBatches(b);
  }, [product.id, isSerial, isBatch]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const submit = async () => {
    setError(null);
    const ok = fe.check({
      serials: isSerial && serialCount === 0 && 'Quét hoặc nhập ít nhất một serial',
      qty: !isSerial && qty <= 0 && 'Số lượng nhập phải lớn hơn 0',
      expiry: isBatch && !expiry && 'Nhập hạn dùng (in trên bao bì)',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await window.pos.stock.receive({
        productId: product.id,
        qty: isSerial ? undefined : qty,
        serials: isSerial ? splitSerials(serialText) : undefined,
        unitCost,
        note,
        updateCostPrice: updateCost,
        batchNo: isBatch ? batchNo : undefined,
        expiryDate: isBatch ? expiry : undefined,
      });
      setProduct(res.product);
      toast.success(`Đã nhập ${res.receivedQty} ${product.unit}`, `${product.name} · tồn kho ${res.product.stockQty}`);
      setQty(1);
      setSerialText('');
      setNote('');
      setBatchNo('');
      setExpiry('');
      setUpdateCost(false);
      onChanged();
      await loadLists();
    } catch (err) {
      const msg = (err as Error).message;
      // Lỗi kiểm tra từ máy → đúng ô nếu nhận ra
      if (/^Giá nhập/.test(msg)) fe.setErrors({ unitCost: msg });
      else if (/^Số lượng nhập/.test(msg)) fe.setErrors({ qty: msg });
      else if (/[Ss]erial/.test(msg)) fe.setErrors({ serials: msg });
      else if (/hạn dùng/.test(msg)) fe.setErrors({ expiry: msg });
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Nhập kho · ${product.name}`}
      subtitle={
        <>
          Tồn hiện tại: <b>{product.stockQty}</b> {product.unit} · Giá nhập {formatVnd(product.costPrice)} ₫
        </>
      }
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" variant="primary" icon={PackagePlus} loading={saving}>
            Nhập {receiveCount > 0 ? `${receiveCount} ${product.unit}` : 'kho'}
          </Button>
        </>
      }
    >
      <Stack gap={20}>
        <FormGrid>
          {isSerial ? (
            <Field
              label="Serial / IMEI"
              required
              error={fe.errors.serials}
              hint={`${serialCount} serial · mỗi dòng một serial, có thể quét liên tục`}
              full
            >
              <Textarea
                autoFocus
                className="mono"
                rows={4}
                placeholder={'SN0001\nSN0002\n…'}
                value={serialText}
                onChange={(e) => {
                  setSerialText(e.target.value);
                  fe.clear('serials');
                }}
              />
            </Field>
          ) : (
            <Field label="Số lượng nhập" required error={fe.errors.qty}>
              <NumberInput
                autoFocus
                min={1}
                value={qty}
                onChange={(v) => {
                  setQty(v);
                  fe.clear('qty');
                }}
                right={product.unit}
              />
            </Field>
          )}
          <Field label={`Giá nhập / ${product.unit}`} error={fe.errors.unitCost}>
            <MoneyInput
              value={unitCost}
              onChange={(v) => {
                setUnitCost(v);
                fe.clear('unitCost');
              }}
            />
          </Field>
          {isBatch && (
            <>
              <Field label="Hạn dùng" required error={fe.errors.expiry} hint={expiry ? expiryBadge(expiry, product.expiryWarnDays ?? undefined).label : 'In trên bao bì'}>
                <Input
                  type="date"
                  value={expiry}
                  onChange={(e) => {
                    setExpiry(e.target.value);
                    fe.clear('expiry');
                  }}
                />
              </Field>
              <Field label="Số lô" hint="Không bắt buộc — cùng số lô + hạn dùng thì cộng vào lô cũ">
                <Input className="mono" value={batchNo} onChange={(e) => setBatchNo(e.target.value.toUpperCase())} />
              </Field>
            </>
          )}
          <Field label="Ghi chú" hint="Nhà cung cấp, số hoá đơn…" full={!isSerial}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </FormGrid>

        {unitCost !== product.costPrice && (
          <Checkbox
            checked={updateCost}
            onChange={setUpdateCost}
            label={
              <>
                Cập nhật giá nhập sản phẩm: {formatVnd(product.costPrice)} → <b>{formatVnd(unitCost)} ₫</b>
              </>
            }
          />
        )}

        {error && <Alert>{error}</Alert>}

        <div>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ...(isSerial ? [{ id: 'serials' as const, label: 'Serial trong kho', count: inStock }] : []),
              ...(isBatch ? [{ id: 'batches' as const, label: 'Lô còn hàng', count: batches.length }] : []),
              { id: 'history' as const, label: 'Lịch sử kho' },
            ]}
          />
          <TableWrap maxHeight={260} className="flat-top">
            {tab === 'batches' ? (
              batches.length === 0 ? (
                <EmptyState icon={PackagePlus} title="Chưa có lô nào còn hàng" description="Nhập kho kèm hạn dùng ở phía trên." />
              ) : (
                <table className="ui-table ui-table--compact">
                  <thead>
                    <tr>
                      <th>Hạn dùng</th>
                      <th>Số lô</th>
                      <th className="num">Còn</th>
                      <th className="num">Giá vốn</th>
                      <th>Ngày nhập</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => {
                      const badge = expiryBadge(b.expiryDate, product.expiryWarnDays ?? undefined);
                      return (
                        <tr key={b.id}>
                          <td className="nowrap">
                            {formatExpiry(b.expiryDate)} <Badge tone={badge.tone}>{badge.label}</Badge>
                          </td>
                          <td className="mono">{b.batchNo ?? '—'}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {b.remaining}
                          </td>
                          <td className="num">{formatVnd(b.costPrice)}</td>
                          <td>{formatDateTime(b.receivedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : tab === 'history' ? (
              history.length === 0 ? (
                <EmptyState icon={History} title="Chưa có lịch sử nhập xuất" />
              ) : (
                <table className="ui-table ui-table--compact">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Loại</th>
                      <th className="num">Số lượng</th>
                      <th className="num">Giá vốn</th>
                      <th>Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((m) => (
                      <tr key={m.id}>
                        <td className="nowrap">{formatDateTime(m.createdAt)}</td>
                        <td>{MOVEMENT_LABEL[m.type]}</td>
                        <td className={`num ${m.qtyChange > 0 ? 'text-success' : 'text-danger'}`} style={{ fontWeight: 600 }}>
                          {m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}
                        </td>
                        <td className="num">{formatVnd(m.unitCost)}</td>
                        <td className="muted">{[m.reason && ADJUST_REASON_LABEL[m.reason], m.note].filter(Boolean).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : serials.length === 0 ? (
              <EmptyState icon={PackagePlus} title="Chưa có serial nào" description="Quét serial vào ô phía trên để nhập kho." />
            ) : (
              <table className="ui-table ui-table--compact">
                <thead>
                  <tr>
                    <th>Serial</th>
                    <th>Trạng thái</th>
                    <th className="num">Giá vốn</th>
                    <th>Ngày nhập</th>
                  </tr>
                </thead>
                <tbody>
                  {serials.map((s) => (
                    <tr key={s.id}>
                      <td className="mono">{s.serial}</td>
                      <td>
                        <Badge tone={SERIAL_TONE[s.status]}>{SERIAL_STATUS_LABEL[s.status]}</Badge>
                      </td>
                      <td className="num">{formatVnd(s.costPrice)}</td>
                      <td>{formatDateTime(s.receivedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </TableWrap>
        </div>
      </Stack>
    </Modal>
  );
}
