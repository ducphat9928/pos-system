import { useMemo, useReducer } from 'react';
import { optionsKey, optionsLabel, optionsTotal, type OrderItemOption, type Product, type ProductSerial } from '@pos/shared-types';
import type { CheckoutItemInput } from '@shared/ipc';

export interface CartLine {
  key: string;
  product: Product;
  serial: ProductSerial | null;
  qty: number;
  /** Đơn giá đã cộng giá tuỳ chọn (size, topping…). */
  unitPrice: number;
  discount: number;
  options: OrderItemOption[];
  /** Ghi chú món (ít đá, không hành…) — lưu vào dòng đơn, in trên hoá đơn. */
  note: string | null;
}

type Action =
  | { type: 'add'; product: Product; serial: ProductSerial | null; options: OrderItemOption[]; note: string | null }
  | { type: 'update'; key: string; patch: Partial<Pick<CartLine, 'qty' | 'unitPrice' | 'discount'>> }
  | { type: 'setOptions'; key: string; options: OrderItemOption[]; note: string | null }
  | { type: 'setNote'; key: string; note: string | null }
  | { type: 'remove'; key: string }
  | { type: 'clear' };

function reducer(lines: CartLine[], action: Action): CartLine[] {
  switch (action.type) {
    case 'add': {
      // Hàng đếm số lượng: quét lại thì cộng dồn (cùng tuỳ chọn + ghi chú). Hàng serial: mỗi serial một dòng.
      if (!action.serial) {
        const key = optionsKey(action.options);
        const existing = lines.find((l) => l.product.id === action.product.id && !l.serial && optionsKey(l.options) === key && l.note === action.note);
        if (existing) return lines.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...lines,
        {
          key: crypto.randomUUID(),
          product: action.product,
          serial: action.serial,
          qty: 1,
          unitPrice: action.product.salePrice + optionsTotal(action.options),
          discount: 0,
          options: action.options,
          note: action.note,
        },
      ];
    }
    case 'update':
      return lines.map((l) => (l.key === action.key ? { ...l, ...action.patch } : l));
    case 'setOptions':
      // Đổi tuỳ chọn: giữ phần giá thu ngân đã sửa tay, chỉ thay phần chênh của tuỳ chọn
      return lines.map((l) =>
        l.key === action.key ? { ...l, options: action.options, note: action.note, unitPrice: Math.max(0, l.unitPrice - optionsTotal(l.options) + optionsTotal(action.options)) } : l,
      );
    case 'setNote':
      return lines.map((l) => (l.key === action.key ? { ...l, note: action.note } : l));
    case 'remove':
      return lines.filter((l) => l.key !== action.key);
    case 'clear':
      return [];
  }
}

export const lineTotal = (l: CartLine) => Math.max(0, l.qty * l.unitPrice - l.discount);

/** Tên hiển thị kèm tuỳ chọn (màn hình khách): "Trà sữa (Size L, Trân châu)". */
export const lineName = (l: CartLine) => (l.options.length ? `${l.product.name} (${optionsLabel(l.options)})` : l.product.name);

export function useCart() {
  const [lines, dispatch] = useReducer(reducer, []);

  return useMemo(
    () => ({
      lines,
      itemCount: lines.reduce((s, l) => s + l.qty, 0),
      subtotal: lines.reduce((s, l) => s + lineTotal(l), 0),
      serialIds: new Set(lines.flatMap((l) => (l.serial ? [l.serial.id] : []))),
      add: (product: Product, serial: ProductSerial | null = null, options: OrderItemOption[] = [], note: string | null = null) =>
        dispatch({ type: 'add', product, serial, options, note }),
      update: (key: string, patch: Partial<Pick<CartLine, 'qty' | 'unitPrice' | 'discount'>>) =>
        dispatch({ type: 'update', key, patch }),
      setOptions: (key: string, options: OrderItemOption[], note: string | null) => dispatch({ type: 'setOptions', key, options, note }),
      setNote: (key: string, note: string | null) => dispatch({ type: 'setNote', key, note }),
      remove: (key: string) => dispatch({ type: 'remove', key }),
      clear: () => dispatch({ type: 'clear' }),
      toCheckoutItems: (): CheckoutItemInput[] =>
        lines.map((l) => ({
          productId: l.product.id,
          serialId: l.serial?.id ?? null,
          qty: l.qty,
          unitPrice: l.unitPrice,
          discount: l.discount,
          options: l.options,
          note: l.note,
        })),
    }),
    [lines],
  );
}

export type Cart = ReturnType<typeof useCart>;
