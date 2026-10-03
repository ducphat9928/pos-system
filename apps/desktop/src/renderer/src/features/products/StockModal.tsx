import { useCallback, useEffect, useState } from 'react';
import { History, PackagePlus } from 'lucide-react';
import type { Product, ProductSerial, SerialStatus, StockMovement } from '@pos/shared-types';
import { formatDateTime, MOVEMENT_LABEL, SERIAL_STATUS_LABEL } from '../../lib/format';
import { formatVnd } from '../../lib/money';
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
  useToast,
  type Tone,
} from '../../ui';

interface Props {
  product: Product;
  onClose: () => void;
  /** Gọi sau khi nhập kho thành công để trang danh sách tải lại tồn kho. */
  onChanged: () => void;
}

type Tab = 'history' | 'serials';

const SERIAL_TONE: Record<SerialStatus, Tone> = {
  in_stock: 'success',
  sold: 'neutral',
  warranty: 'warning',
  returned: 'primary',
  defective: 'danger',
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
  const [qty, setQty] = useState(1);
  const [serialText, setSerialText] = useState('');
  const [unitCost, setUnitCost] = useState(product.costPrice);
  const [updateCost, setUpdateCost] = useState(false);
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<Tab>(isSerial ? 'serials' : 'history');
  const [history, setHistory] = useState<StockMovement[]>([]);
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const serialCount = splitSerials(serialText).length;
  const receiveCount = isSerial ? serialCount : qty;
  const inStock = serials.filter((s) => s.status === 'in_stock').length;

  const loadLists = useCallback(async () => {
    const [h, s] = await Promise.all([
      window.pos.stock.history(product.id, 50),
      isSerial ? window.pos.stock.listSerials(product.id) : Promise.resolve([]),
    ]);
    setHistory(h);
    setSerials(s);
  }, [product.id, isSerial]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const submit = async () => {
    if (receiveCount <= 0) return;
    setSaving(true);
    setError(null);
    try {
      const res = await window.pos.stock.receive({
        productId: product.id,
        qty: isSerial ? undefined : qty,
        serials: isSerial ? splitSerials(serialText) : undefined,
        unitCost,
        note,
        updateCostPrice: updateCost,
      });
      setProduct(res.product);
      toast.success(`Đã nhập ${res.receivedQty} ${product.unit}`, `${product.name} · tồn kho ${res.product.stockQty}`);
      setQty(1);
      setSerialText('');
      setNote('');
      setUpdateCost(false);
      onChanged();
      await loadLists();
    } catch (err) {
      setError((err as Error).message);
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
          <Button type="submit" variant="primary" icon={PackagePlus} loading={saving} disabled={receiveCount <= 0}>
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
              hint={`${serialCount} serial · mỗi dòng một serial, có thể quét liên tục`}
              full
            >
              <Textarea
                autoFocus
                className="mono"
                rows={4}
                placeholder={'SN0001\nSN0002\n…'}
                value={serialText}
                onChange={(e) => setSerialText(e.target.value)}
              />
            </Field>
          ) : (
            <Field label="Số lượng nhập">
              <NumberInput autoFocus min={1} value={qty} onChange={setQty} right={product.unit} />
            </Field>
          )}
          <Field label={`Giá nhập / ${product.unit}`}>
            <MoneyInput value={unitCost} onChange={setUnitCost} />
          </Field>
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
              { id: 'history' as const, label: 'Lịch sử kho' },
            ]}
          />
          <TableWrap maxHeight={260} className="flat-top">
            {tab === 'history' ? (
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
                        <td className="muted">{m.note}</td>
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
