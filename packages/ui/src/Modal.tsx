import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { allocModalId, popModal, pushModal, useHotkeys } from './hooks/useHotkeys';
import { IconButton } from './Button';
import { cx } from './cx';

interface ModalProps {
  title: ReactNode;
  subtitle?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  onClose: () => void;
  /** Nút ở chân modal. */
  footer?: ReactNode;
  /** Bọc nội dung trong <form> (noValidate — lỗi hiện dưới ô qua Field, không dùng popup trình duyệt): Enter trong ô nhập sẽ gọi onSubmit. */
  onSubmit?: () => void;
  /** Ẩn header (modal tự vẽ phần đầu, vd màn thanh toán thành công). */
  hideHeader?: boolean;
  /** Không đóng khi bấm ra ngoài (tránh mất dữ liệu đang nhập dở). */
  dismissable?: boolean;
  /** false: ẩn nút X và bỏ qua Esc — buộc người dùng chọn một nút ở chân modal. */
  closable?: boolean;
  /** Phím tắt chỉ chạy khi modal này nằm trên cùng, vd { F9: confirm }. */
  hotkeys?: Record<string, () => void>;
  children: ReactNode;
}

/** Modal hiển thị qua portal; Esc chỉ đóng modal trên cùng. */
export function Modal({
  title,
  subtitle,
  size = 'md',
  onClose,
  footer,
  onSubmit,
  hideHeader,
  dismissable = true,
  closable = true,
  hotkeys,
  children,
}: ModalProps) {
  const [id] = useState(allocModalId);
  useEffect(() => {
    pushModal(id);
    return () => popModal(id);
  }, [id]);
  useHotkeys({ ...hotkeys, ...(closable ? { Escape: onClose } : {}) }, { modalId: id });

  const content = (
    <>
      {!hideHeader && (
        <div className="ui-modal__header">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="ui-modal__title">{title}</h2>
            {subtitle && <p className="ui-modal__subtitle">{subtitle}</p>}
          </div>
          {closable && <IconButton icon={X} label="Đóng (Esc)" size="sm" onClick={onClose} />}
        </div>
      )}
      <div className="ui-modal__body">{children}</div>
      {footer && <div className="ui-modal__footer">{footer}</div>}
    </>
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit?.();
  };

  // Render phía server (Next.js) không có document → bỏ qua; modal chỉ mở sau tương tác người dùng.
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="ui-modal-backdrop" onMouseDown={dismissable && closable ? onClose : undefined}>
      {onSubmit ? (
        <form noValidate className={cx('ui-modal', `ui-modal--${size}`)} onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}>
          {content}
        </form>
      ) : (
        <div className={cx('ui-modal', `ui-modal--${size}`)} role="dialog" onMouseDown={(e) => e.stopPropagation()}>
          {content}
        </div>
      )}
    </div>,
    document.body,
  );
}
