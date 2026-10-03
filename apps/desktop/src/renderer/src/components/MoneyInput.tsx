import { formatVnd, parseVnd } from '../lib/money';

interface Props {
  value: number;
  onChange: (value: number) => void;
  id?: string;
}

/** Ô nhập tiền VND, tự chèn dấu chấm phân cách hàng nghìn khi gõ. */
export function MoneyInput({ value, onChange, id }: Props) {
  return (
    <div className="money-input">
      <input
        id={id}
        inputMode="numeric"
        value={value ? formatVnd(value) : ''}
        placeholder="0"
        onChange={(e) => onChange(parseVnd(e.target.value))}
      />
      <span>₫</span>
    </div>
  );
}
