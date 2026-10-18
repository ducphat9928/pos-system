import { forwardRef, useEffect, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import type { Product, ProductSerial } from '@pos/shared-types';
import { useDebouncedValue } from '@pos/ui';
import { formatVnd } from '@pos/ui';
import { Badge, cx, Input, Kbd } from '@pos/ui';
import { useShopType } from '../../hooks/useLicense';
import { MEMBER_CODE_RE } from '@shared/loyalty';

interface Props {
  /** Serial đang có trong giỏ (không cho quét lại). */
  serialIdsInCart: Set<string>;
  onAdd: (product: Product, serial?: ProductSerial) => void;
  onError: (message: string) => void;
  /** Quét QR thẻ thành viên (TV + 10 số) → chọn khách; trả false nếu không có khách đó. */
  onMemberScan?: (code: string) => Promise<boolean>;
  /** Không phải sản phẩm → thử như mã voucher; false = không có mã đó (báo không tìm thấy sản phẩm). */
  onVoucherScan?: (code: string) => Promise<boolean>;
  /** Ô nhỏ trong cửa sổ khác (vd Thanh toán): không tự focus, không có phím F2. */
  compact?: boolean;
}

/**
 * Ô quét/tìm sản phẩm. Enter xử lý theo thứ tự:
 * dòng đang chọn bằng phím mũi tên → serial → mã vạch/SKU khớp chính xác → kết quả duy nhất.
 */
export const ProductSearch = forwardRef<HTMLInputElement, Props>(function ProductSearch({ serialIdsInCart, onAdd, onError, onMemberScan, onVoucherScan, compact }, ref) {
  const shop = useShopType();
  const [text, setText] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const query = useDebouncedValue(text.trim(), 120);

  useEffect(() => {
    if (!query) return setResults([]);
    let cancelled = false;
    void window.pos.products.list({ search: query }).then((r) => !cancelled && setResults(r.slice(0, 8)));
    return () => {
      cancelled = true;
    };
  }, [query]);

  const reset = () => {
    setText('');
    setResults([]);
    setHighlight(-1);
  };

  const add = (p: Product, serial?: ProductSerial) => {
    reset();
    onAdd(p, serial);
  };

  const onEnter = async () => {
    if (highlight >= 0 && results[highlight]) return add(results[highlight]);
    const q = text.trim();
    if (!q) return;

    // Thẻ thành viên: máy quét gõ mã thẻ vào ô này như mã vạch
    const code = q.replace(/\s/g, '').toUpperCase();
    if (onMemberScan && MEMBER_CODE_RE.test(code)) {
      reset();
      if (!(await onMemberScan(code))) onError(`Không tìm thấy khách có mã thẻ ${code}`);
      return;
    }

    const serial = await window.pos.stock.findSerial(q);
    if (serial) {
      if (serial.status !== 'in_stock') return onError(`Serial ${serial.serial} không còn trong kho`);
      if (serialIdsInCart.has(serial.id)) return onError(`Serial ${serial.serial} đã có trong giỏ`);
      const product = await window.pos.products.get(serial.productId);
      if (product) return add(product, serial);
    }

    const list = await window.pos.products.list({ search: q });
    const exact = list.find((p) => p.barcode === q || p.sku === q.toUpperCase());
    const pick = exact ?? (list.length === 1 ? list[0] : undefined);
    if (pick) return add(pick);
    // Quét / gõ mã trên phiếu voucher
    if (list.length === 0 && onVoucherScan && (await onVoucherScan(q))) return reset();
    if (list.length === 0) {
      onError(`Không tìm thấy sản phẩm "${q}"`);
      setText('');
    } else {
      setResults(list.slice(0, 8));
      setHighlight(0);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <Input
        ref={ref}
        autoFocus={!compact}
        size={compact ? 'md' : 'lg'}
        icon={ScanBarcode}
        right={compact ? undefined : <Kbd>F2</Kbd>}
        placeholder={shop.warranty ? `Quét mã vạch / serial hoặc gõ tên ${shop.itemLabel}…` : shop.barcode ? `Quét mã vạch hoặc gõ tên ${shop.itemLabel}…` : `Gõ tên ${shop.itemLabel}…`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setHighlight(-1);
        }}
        onBlur={() => setTimeout(() => setResults([]), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void onEnter();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, -1));
          } else if (e.key === 'Escape') {
            reset();
          }
        }}
      />
      {results.length > 0 && text.trim() && (
        <ul className="ui-popover">
          {results.map((p, i) => (
            <li
              key={p.id}
              className={cx('ui-option', i === highlight && 'ui-option--active')}
              onMouseDown={(e) => {
                e.preventDefault();
                add(p);
              }}
              onMouseEnter={() => setHighlight(i)}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>
                  {p.name} {p.trackingMode === 'serial' && <Badge tone="primary">Serial</Badge>}
                </div>
                <div className="muted mono" style={{ fontSize: 12 }}>
                  {p.sku}
                </div>
              </div>
              {p.isService ? (
                <Badge tone="primary">Dịch vụ</Badge>
              ) : (
                <Badge tone={p.stockQty > p.minStockQty ? 'success' : p.stockQty > 0 ? 'warning' : 'danger'}>Tồn {p.stockQty}</Badge>
              )}
              <b className="num" style={{ minWidth: 100 }}>
                {formatVnd(p.salePrice)}
              </b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
