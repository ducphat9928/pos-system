import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';

interface FlexProps {
  gap?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/** Xếp dọc, cách đều. */
export function Stack({ gap = 12, className, style, children }: FlexProps) {
  return (
    <div className={cx('stack', className)} style={{ gap, ...style }}>
      {children}
    </div>
  );
}

/** Xếp ngang, căn giữa theo chiều dọc. */
export function Row({ gap = 8, className, style, children }: FlexProps) {
  return (
    <div className={cx('row', className)} style={{ gap, ...style }}>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="ui-page-header">
      <div>
        <h1 className="ui-page-header__title">{title}</h1>
        {subtitle && <p className="ui-page-header__subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="ui-page-header__actions">{actions}</div>}
    </header>
  );
}

interface CardProps {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Bỏ padding thân thẻ (khi chứa bảng). */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

export function Card({ title, description, actions, flush, className, children }: CardProps) {
  return (
    <section className={cx('ui-card', className)}>
      {title && (
        <div className="ui-card__header">
          <div>
            <h3 className="ui-card__title">{title}</h3>
            {description && <p className="ui-card__desc">{description}</p>}
          </div>
          {actions && <div style={{ marginLeft: 'auto' }}>{actions}</div>}
        </div>
      )}
      {flush ? children : <div className="ui-card__body">{children}</div>}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="ui-stat">
      <span className="ui-stat__label">{label}</span>
      <span className="ui-stat__value">{value}</span>
      {hint && <span className="ui-stat__hint">{hint}</span>}
    </div>
  );
}

interface TabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  items: { id: T; label: ReactNode; count?: number }[];
}

export function Tabs<T extends string>({ value, onChange, items }: TabsProps<T>) {
  return (
    <div className="ui-tabs" role="tablist">
      {items.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === value}
          className={cx('ui-tab', t.id === value && 'ui-tab--active')}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined && <span className="ui-badge ui-badge--neutral">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  items: { id: T; label: ReactNode }[];
}

/** Nhóm nút chọn một (vd: Tiền mặt / Chuyển khoản). */
export function Segmented<T extends string>({ value, onChange, items }: SegmentedProps<T>) {
  return (
    <div className="ui-segmented" role="group">
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={it.id === value} onClick={() => onChange(it.id)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function TableWrap({ children, className, maxHeight }: { children: ReactNode; className?: string; maxHeight?: number }) {
  return (
    <div className={cx('ui-table-wrap', className)} style={maxHeight ? { maxHeight } : undefined}>
      {children}
    </div>
  );
}
