import { useMemo, useReducer } from 'react';
import type { Product, ProductSerial } from '@pos/shared-types';
import type { CheckoutItemInput } from '@shared/ipc';

export interface CartLine {
  key: string;
  product: Product;
  serial: ProductSerial | null;
  qty: number;
  unitPrice: number;
  discount: number;
}

type Action =
  | { type: 'add'; product: Product; serial: ProductSerial | null }
  | { type: 'update'; key: string; patch: Partial<Pick<CartLine, 'qty' | 'unitPrice' | 'discount'>> }
  | { type: 'remove'; key: string }
  | { type: 'clear' };

function reducer(lines: CartLine[], action: Action): CartLine[] {
  switch (action.type) {
    case 'add': {
      // Hàng đếm số lượng: quét lại thì cộng dồn. Hàng serial: mỗi serial một dòng.
      if (!action.serial) {
        const existing = lines.find((l) => l.product.id === action.product.id && !l.serial);
        if (existing) return lines.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...lines,
        {
          key: crypto.randomUUID(),
          product: action.product,
          serial: action.serial,
          qty: 1,
          unitPrice: action.product.salePrice,
          discount: 0,
        },
      ];
    }
    case 'update':
      return lines.map((l) => (l.key === action.key ? { ...l, ...action.patch } : l));
    case 'remove':
      return lines.filter((l) => l.key !== action.key);
    case 'clear':
      return [];
  }
}

export const lineTotal = (l: CartLine) => Math.max(0, l.qty * l.unitPrice - l.discount);

export function useCart() {
  const [lines, dispatch] = useReducer(reducer, []);

  return useMemo(
    () => ({
      lines,
      itemCount: lines.reduce((s, l) => s + l.qty, 0),
      subtotal: lines.reduce((s, l) => s + lineTotal(l), 0),
      serialIds: new Set(lines.flatMap((l) => (l.serial ? [l.serial.id] : []))),
      add: (product: Product, serial: ProductSerial | null = null) => dispatch({ type: 'add', product, serial }),
      update: (key: string, patch: Partial<Pick<CartLine, 'qty' | 'unitPrice' | 'discount'>>) =>
        dispatch({ type: 'update', key, patch }),
      remove: (key: string) => dispatch({ type: 'remove', key }),
      clear: () => dispatch({ type: 'clear' }),
      toCheckoutItems: (): CheckoutItemInput[] =>
        lines.map((l) => ({
          productId: l.product.id,
          serialId: l.serial?.id ?? null,
          qty: l.qty,
          unitPrice: l.unitPrice,
          discount: l.discount,
        })),
    }),
    [lines],
  );
}

export type Cart = ReturnType<typeof useCart>;
