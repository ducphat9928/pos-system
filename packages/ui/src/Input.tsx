import { forwardRef, useEffect, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { formatVnd, parseVnd } from './money';
import { cx } from './cx';

type InputSize = 'sm' | 'md' | 'lg';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: InputSize;
  icon?: LucideIcon;
  /** Nội dung bên phải ô (đơn vị, phím tắt…). */
  right?: ReactNode;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'md', icon: Icon, right, invalid, className, ...rest },
  ref,
) {
  return (
    <div className={cx('ui-input-wrap', size === 'lg' && 'ui-input-wrap--lg')}>
      <input
        ref={ref}
        className={cx(
          'ui-input',
          size !== 'md' && `ui-input--${size}`,
          Icon && 'ui-input--has-left',
          right != null && 'ui-input--has-right',
          invalid && 'ui-input--invalid',
          className,
        )}
        aria-invalid={invalid || undefined}
        {...rest}
      />
      {Icon && (
        <span className="ui-input-icon">
          <Icon size={size === 'lg' ? 20 : 17} />
        </span>
      )}
      {right != null && <span className="ui-input-right">{right}</span>}
    </div>
  );
});

/** Tiền tối đa nhập được (12 chữ số) — chặn số dài vượt giới hạn an toàn của JavaScript / cột BIGINT. */
const MAX_MONEY = 999_999_999_999;

export interface MoneyInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
}

/** Ô nhập tiền VND: chỉ nhận chữ số, tự chèn dấu chấm hàng nghìn, trả về số nguyên không âm. */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { value, onChange, className, ...rest },
  ref,
) {
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      placeholder="0"
      right="₫"
      value={value ? formatVnd(value) : ''}
      onChange={(e) => {
        const n = parseVnd(e.target.value);
        if (n <= MAX_MONEY) onChange(n);
      }}
      onFocus={(e) => e.currentTarget.select()}
      className={cx('ui-input--money', className)}
      {...rest}
    />
  );
});

export interface NumberInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type' | 'min' | 'max'> {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}

/**
 * Ô nhập số nguyên không âm (số lượng, số tháng, số công…): chỉ nhận chữ số, bàn phím số, tự giới hạn min–max.
 * Xoá trắng được khi đang gõ (rời ô thì về lại số hợp lệ); không dùng type="number" (cuộn chuột / gõ e . - làm sai số).
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  { value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, onBlur, ...rest },
  ref,
) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const [text, setText] = useState(String(value));
  // Giá trị đổi từ bên ngoài (nút +/−, gợi ý…) → hiện lại
  useEffect(() => {
    setText((t) => (t !== '' && Number(t) === value ? t : String(value)));
  }, [value]);
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      value={text}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 15);
        if (digits === '') return setText('');
        // Đang gõ: chỉ chặn vượt max ngay; dưới min (vd đang gõ dở "1" khi min = 10) để rời ô mới chỉnh
        const n = Math.min(max, Number(digits));
        setText(String(n));
        if (n >= min) onChange(n);
      }}
      onBlur={(e) => {
        // Bỏ trống / dưới min → về số hợp lệ gần nhất
        const n = text === '' ? clamp(min) : clamp(Number(text));
        setText(String(n));
        if (n !== value) onChange(n);
        onBlur?.(e);
      }}
      onFocus={(e) => e.currentTarget.select()}
      {...rest}
    />
  );
});

/** Giữ lại chữ số (và dấu + ở đầu nếu cho phép) — dùng cho SĐT, số tài khoản, mã số. */
export function cleanDigits(text: string, allowPlus = false): string {
  const plus = allowPlus && text.trimStart().startsWith('+');
  return (plus ? '+' : '') + text.replace(/\D/g, '');
}

export interface DigitsInputProps extends InputProps {
  /** Cho phép dấu + ở đầu (số điện thoại quốc tế). */
  allowPlus?: boolean;
}

/**
 * Ô chỉ nhận chữ số (số tài khoản, mã số, ID…) — giữ số 0 ở đầu, bàn phím số trên điện thoại.
 * Lọc ngay khi gõ / dán; dùng được cả ô có state (value + onChange) lẫn ô thường trong form (defaultValue + name).
 */
export const DigitsInput = forwardRef<HTMLInputElement, DigitsInputProps>(function DigitsInput({ allowPlus, onChange, ...rest }, ref) {
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      {...rest}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const clean = cleanDigits(e.target.value, allowPlus);
        if (clean !== e.target.value) e.target.value = clean;
        onChange?.(e);
      }}
    />
  );
});

/** Ô số điện thoại: chỉ chữ số (và + ở đầu), bàn phím số điện thoại, tối đa 15 ký tự. */
export const PhoneInput = forwardRef<HTMLInputElement, Omit<DigitsInputProps, 'allowPlus'>>(function PhoneInput(props, ref) {
  return <DigitsInput ref={ref} type="tel" inputMode="tel" autoComplete="tel" maxLength={15} placeholder="VD: 0912345678" allowPlus {...props} />;
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, invalid, children, ...rest }, ref) {
  return (
    <div className="ui-input-wrap">
      <select ref={ref} className={cx('ui-select', invalid && 'ui-input--invalid', className)} {...rest}>
        {children}
      </select>
      <span className="ui-select-chevron">
        <ChevronDown size={16} />
      </span>
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={cx('ui-textarea', className)} {...rest} />;
});

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
}

export function Checkbox({ checked, onChange, label, className, ...rest }: CheckboxProps) {
  return (
    <label className={cx('ui-check', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
      {label}
    </label>
  );
}
