import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cx } from './cx';

type ToastTone = 'success' | 'danger' | 'info';

interface ToastInput {
  tone?: ToastTone;
  title: ReactNode;
  description?: ReactNode;
  /** ms, mặc định 3500 (lỗi: 6000). */
  duration?: number;
  /** Thông báo cùng key thay cho thông báo cũ (vd "chuyển thiếu" → "đã nhận đủ" của cùng một đơn). */
  key?: string;
}

interface ToastItem extends ToastInput {
  id: number;
}

interface ToastApi {
  show: (t: ToastInput) => void;
  success: (title: ReactNode, description?: ReactNode) => void;
  error: (title: ReactNode, description?: ReactNode) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICON = { success: CheckCircle2, danger: XCircle, info: Info };

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  // Chỉ tạo portal sau khi gắn vào trang: khi render trên server (Next.js) không có `document`.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback(
    (t: ToastInput) => {
      const id = nextId++;
      setItems((list) => [...list.filter((x) => !t.key || x.key !== t.key).slice(-3), { ...t, id }]);
      setTimeout(() => dismiss(id), t.duration ?? (t.tone === 'danger' ? 6000 : 3500));
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, description) => show({ tone: 'success', title, description }),
      error: (title, description) => show({ tone: 'danger', title, description }),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {mounted &&
        createPortal(
        <div className="ui-toasts" aria-live="polite">
          {items.map((t) => {
            const tone = t.tone ?? 'info';
            const Icon = ICON[tone];
            return (
              <div key={t.id} className={cx('ui-toast', `ui-toast--${tone}`)}>
                <Icon size={20} className="ui-toast__icon" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ui-toast__title">{t.title}</div>
                  {t.description && <div className="ui-toast__desc">{t.description}</div>}
                </div>
                <button className="ui-btn ui-btn--ghost ui-btn--sm ui-btn--icon" onClick={() => dismiss(t.id)} aria-label="Đóng">
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast phải nằm trong <ToastProvider>');
  return ctx;
}
