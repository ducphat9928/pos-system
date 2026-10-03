import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';
import { cx } from './cx';
import { Kbd } from './Kbd';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  block?: boolean;
  /** Hiện phím tắt bên phải nhãn, vd "F9". */
  shortcut?: string;
  children?: ReactNode;
}

const ICON_SIZE: Record<ButtonSize, number> = { sm: 15, md: 17, lg: 20 };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    icon: Icon,
    iconRight: IconRight,
    loading,
    block,
    shortcut,
    className,
    disabled,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const s = ICON_SIZE[size];
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx('ui-btn', `ui-btn--${variant}`, size !== 'md' && `ui-btn--${size}`, block && 'ui-btn--block', className)}
      {...rest}
    >
      {loading ? <Loader2 size={s} className="ui-spin" /> : Icon && <Icon size={s} />}
      {children}
      {IconRight && <IconRight size={s} />}
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'iconRight' | 'shortcut'> {
  icon: LucideIcon;
  /** Bắt buộc: hiện khi rê chuột và cho trình đọc màn hình. */
  label: string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'ghost', className, ...rest },
  ref,
) {
  return <Button ref={ref} variant={variant} title={label} aria-label={label} className={cx('ui-btn--icon', className)} {...rest} />;
});
