import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { formatVnd, parseVnd } from '../lib/money';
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

export interface MoneyInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
}

/** Ô nhập tiền VND: tự chèn dấu chấm hàng nghìn, trả về số nguyên. */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { value, onChange, className, ...rest },
  ref,
) {
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      placeholder="0"
      right="₫"
      value={value ? formatVnd(value) : ''}
      onChange={(e) => onChange(parseVnd(e.target.value))}
      onFocus={(e) => e.currentTarget.select()}
      className={cx('ui-input--money', className)}
      {...rest}
    />
  );
});

export interface NumberInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
  min?: number;
}

/** Ô nhập số nguyên không âm (số lượng, số tháng…). */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  { value, onChange, min = 0, ...rest },
  ref,
) {
  return (
    <Input
      ref={ref}
      type="number"
      min={min}
      value={value}
      onChange={(e) => onChange(Math.max(min, Math.trunc(Number(e.target.value)) || min))}
      onFocus={(e) => e.currentTarget.select()}
      {...rest}
    />
  );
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
