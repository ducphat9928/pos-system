import { ShoppingCart, StickyNote, Trash2 } from 'lucide-react';
import { formatVnd } from '@pos/ui';
import { EmptyState, IconButton, MoneyInput, NumberInput, TableWrap } from '@pos/ui';
import { optionsLabel, ucFirst } from '@pos/shared-types';
import { useShopType } from '../../hooks/useLicense';
import { lineTotal, type Cart, type CartLine } from './useCart';

interface Props {
  cart: Cart;
  /** Món có nhóm tuỳ chọn (size, topping…) → hiện nút đổi tuỳ chọn. */
  canEditOptions?: (line: CartLine) => boolean;
  onEditOptions?: (line: CartLine) => void;
  /** Thêm / sửa ghi chú dòng. */
  onEditNote?: (line: CartLine) => void;
}

export function CartTable({ cart, canEditOptions, onEditOptions, onEditNote }: Props) {
  const shop = useShopType();
  const scan = shop.warranty ? 'Quét mã vạch, quét serial hoặc gõ' : shop.barcode ? 'Quét mã vạch hoặc gõ' : 'Gõ';
  return (
    <TableWrap className="cart-table">
      {cart.lines.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="Giỏ hàng trống"
          description={`${scan} tên ${shop.itemLabel} vào ô tìm kiếm (hoặc bấm ô Chọn nhanh) để thêm vào giỏ.`}
        />
      ) : (
        <table className="ui-table">
          <thead>
            <tr>
              <th style={{ width: 32 }}>#</th>
              <th>{ucFirst(shop.itemLabel)}</th>
              <th className="num" style={{ width: 72 }}>
                SL
              </th>
              <th className="num" style={{ width: 124 }}>
                Đơn giá
              </th>
              <th className="num" style={{ width: 108 }}>
                Giảm
              </th>
              <th className="num" style={{ width: 110 }}>
                Thành tiền
              </th>
              <th style={{ width: 76 }} />
            </tr>
          </thead>
          <tbody>
            {cart.lines.map((l, i) => {
              const overStock = !l.serial && !l.product.isService && l.qty > l.product.stockQty;
              return (
                <tr key={l.key}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{l.product.name}</div>
                    {canEditOptions?.(l) ? (
                      <button type="button" className="cart-options" title="Đổi tuỳ chọn" onClick={() => onEditOptions?.(l)}>
                        {l.options.length > 0 ? `+ ${optionsLabel(l.options)}` : '+ Chọn tuỳ chọn'}
                      </button>
                    ) : (
                      l.options.length > 0 && <div className="cell-sub">+ {optionsLabel(l.options)}</div>
                    )}
                    {l.note && (
                      <button type="button" className="cart-options cart-note" title="Sửa ghi chú" onClick={() => onEditNote?.(l)}>
                        * {l.note}
                      </button>
                    )}
                    <div className="cell-sub">
                      <span className="mono">{l.serial ? `S/N ${l.serial.serial}` : l.product.sku}</span>
                      {l.product.warrantyMonths > 0 && ` · BH ${l.product.warrantyMonths} tháng`}
                      {overStock && <span className="text-danger"> · chỉ còn {l.product.stockQty}</span>}
                    </div>
                  </td>
                  <td>
                    <NumberInput
                      size="sm"
                      min={1}
                      disabled={!!l.serial}
                      invalid={overStock}
                      className="num"
                      value={l.qty}
                      onChange={(qty) => cart.update(l.key, { qty })}
                    />
                  </td>
                  <td>
                    <MoneyInput size="sm" value={l.unitPrice} onChange={(unitPrice) => cart.update(l.key, { unitPrice })} />
                  </td>
                  <td>
                    <MoneyInput size="sm" value={l.discount} onChange={(discount) => cart.update(l.key, { discount })} />
                  </td>
                  <td className="num" style={{ fontWeight: 600 }}>
                    {formatVnd(lineTotal(l))}
                  </td>
                  <td className="nowrap">
                    {onEditNote && <IconButton size="sm" icon={StickyNote} label={l.note ? 'Sửa ghi chú' : 'Thêm ghi chú'} onClick={() => onEditNote(l)} />}
                    <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá dòng" onClick={() => cart.remove(l.key)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </TableWrap>
  );
}
