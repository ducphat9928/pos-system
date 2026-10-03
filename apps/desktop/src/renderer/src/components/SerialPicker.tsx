import { useEffect, useState } from 'react';
import type { Product, ProductSerial } from '@pos/shared-types';
import { formatDateTime } from '../lib/format';

interface Props {
  product: Product;
  /** Serial đã có trong giỏ, không cho chọn lại. */
  excludeIds: Set<string>;
  onPick: (serial: ProductSerial) => void;
  onClose: () => void;
}

/** Chọn serial khi bán sản phẩm quản lý theo serial: quét serial hoặc bấm chọn trong danh sách. */
export function SerialPicker({ product, excludeIds, onPick, onClose }: Props) {
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.pos.stock
      .listSerials(product.id, 'in_stock')
      .then((list) => setSerials(list.filter((s) => !excludeIds.has(s.id))));
  }, [product.id, excludeIds]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = filter.trim().toUpperCase();
  const visible = q ? serials.filter((s) => s.serial.includes(q)) : serials;

  const onEnter = () => {
    const exact = serials.find((s) => s.serial === q);
    const pick = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (pick) onPick(pick);
    else setError(q ? `Không có serial "${q}" trong kho của sản phẩm này` : 'Quét hoặc chọn một serial');
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal narrow" onMouseDown={(e) => e.stopPropagation()}>
        <h2>
          Chọn serial — {product.name}
          <span className="subtle"> · còn {serials.length}</span>
        </h2>
        <input
          autoFocus
          className="mono"
          placeholder="Quét hoặc gõ serial rồi Enter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onEnter();
            }
          }}
        />
        {error && <div className="alert">{error}</div>}
        <div className="table-wrap small" style={{ marginTop: 12 }}>
          <table>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => onPick(s)}>
                  <td className="mono">{s.serial}</td>
                  <td className="subtle">nhập {formatDateTime(s.receivedAt)}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td className="empty">Không còn serial nào trong kho.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
