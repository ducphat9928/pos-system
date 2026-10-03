import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Product, ProductSerial, StockMovement } from '@pos/shared-types';
import { formatDateTime, MOVEMENT_LABEL, SERIAL_STATUS_LABEL } from '../lib/format';
import { formatVnd } from '../lib/money';
import { MoneyInput } from './MoneyInput';

interface Props {
  product: Product;
  onClose: () => void;
  /** Gọi sau khi nhập kho thành công để trang danh sách tải lại tồn kho. */
  onChanged: () => void;
}

type Tab = 'history' | 'serials';

/** Tách danh sách serial dán/quét vào: mỗi dòng, dấu phẩy hoặc dấu chấm phẩy là một serial. */
const splitSerials = (text: string) =>
  text
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

export function StockModal({ product: initial, onClose, onChanged }: Props) {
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
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const serialCount = splitSerials(serialText).length;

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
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
      setSuccess(`Đã nhập ${res.receivedQty} ${product.unit}. Tồn kho: ${res.product.stockQty}.`);
      setQty(1);
      setSerialText('');
      setNote('');
      onChanged();
      await loadLists();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>
          Nhập kho — {product.name}
          <span className="subtle">
            {' '}
            · Tồn: <b>{product.stockQty}</b> {product.unit}
          </span>
        </h2>

        <form onSubmit={submit}>
          <div className="grid">
            {isSerial ? (
              <label className="span-2">
                Serial / IMEI — mỗi dòng một serial (có thể quét liên tục)
                <textarea
                  autoFocus
                  className="mono"
                  rows={5}
                  value={serialText}
                  onChange={(e) => setSerialText(e.target.value)}
                />
                <span className="subtle">{serialCount} serial</span>
              </label>
            ) : (
              <label>
                Số lượng nhập
                <input
                  autoFocus
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Math.max(0, Math.trunc(Number(e.target.value)) || 0))}
                />
              </label>
            )}
            <label>
              Giá nhập / {product.unit}
              <MoneyInput value={unitCost} onChange={setUnitCost} />
            </label>
            <label className={isSerial ? '' : 'span-2'}>
              Ghi chú (nhà cung cấp, số hoá đơn…)
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {unitCost !== product.costPrice && (
              <label className="checkbox span-2">
                <input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />
                Cập nhật giá nhập sản phẩm ({formatVnd(product.costPrice)} → {formatVnd(unitCost)})
              </label>
            )}
          </div>

          {error && <div className="alert">{error}</div>}
          {success && <div className="success">{success}</div>}

          <div className="actions">
            <span className="spacer" />
            <button type="button" onClick={onClose}>
              Đóng (Esc)
            </button>
            <button type="submit" className="primary" disabled={saving || (isSerial ? serialCount === 0 : qty <= 0)}>
              {saving ? 'Đang lưu…' : `Nhập kho${isSerial && serialCount ? ` (${serialCount})` : ''}`}
            </button>
          </div>
        </form>

        <div className="tabs">
          {isSerial && (
            <button className={tab === 'serials' ? 'active' : ''} onClick={() => setTab('serials')}>
              Serial ({serials.length})
            </button>
          )}
          <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
            Lịch sử kho
          </button>
        </div>

        <div className="table-wrap small">
          {tab === 'history' ? (
            <table>
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Loại</th>
                  <th className="num">SL</th>
                  <th className="num">Giá vốn</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {history.map((m) => (
                  <tr key={m.id}>
                    <td>{formatDateTime(m.createdAt)}</td>
                    <td>{MOVEMENT_LABEL[m.type]}</td>
                    <td className={`num ${m.qtyChange > 0 ? 'pos' : 'neg'}`}>
                      {m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}
                    </td>
                    <td className="num">{formatVnd(m.unitCost)}</td>
                    <td>{m.note ?? ''}</td>
                  </tr>
                ))}
                {history.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">
                      Chưa có lịch sử.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table>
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
                      <span className={`tag flush status-${s.status}`}>{SERIAL_STATUS_LABEL[s.status]}</span>
                    </td>
                    <td className="num">{formatVnd(s.costPrice)}</td>
                    <td>{formatDateTime(s.receivedAt)}</td>
                  </tr>
                ))}
                {serials.length === 0 && (
                  <tr>
                    <td colSpan={4} className="empty">
                      Chưa có serial nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
