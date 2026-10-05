import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';

interface FieldProps {
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** Chiếm hết các cột trong FormGrid. */
  full?: boolean;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

/** Nhãn + ô nhập + gợi ý/lỗi. Bọc trong <label> để bấm nhãn là focus vào ô. */
export function Field({ label, required, hint, error, full, htmlFor, className, children }: FieldProps) {
  return (
    <label className={cx('ui-field', full && 'span-all', error && 'ui-field--error', className)} htmlFor={htmlFor}>
      {label && (
        <span className="ui-field__label">
          {label}
          {required && <span className="req">*</span>}
        </span>
      )}
      {children}
      {error ? <span className="ui-field__error">{error}</span> : hint && <span className="ui-field__hint">{hint}</span>}
    </label>
  );
}

export function FormGrid({ cols = 2, children }: { cols?: number; children: ReactNode }) {
  return (
    <div className="ui-form-grid" style={{ '--cols': cols } as CSSProperties}>
      {children}
    </div>
  );
}
