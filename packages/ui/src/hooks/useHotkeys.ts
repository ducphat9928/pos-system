import { useEffect, useRef } from 'react';

/**
 * Chồng modal đang mở (id theo thứ tự mở). Dùng để:
 * - Esc chỉ đóng modal trên cùng
 * - phím tắt của trang tự tắt khi đang có modal
 */
const modalStack: number[] = [];
let nextModalId = 1;

export function allocModalId(): number {
  return nextModalId++;
}

/** Gọi trong useEffect (không gọi lúc render: StrictMode chạy render hai lần). */
export function pushModal(id: number): void {
  modalStack.push(id);
}

export function popModal(id: number): void {
  const i = modalStack.lastIndexOf(id);
  if (i >= 0) modalStack.splice(i, 1);
}

export function isTopModal(id: number): boolean {
  return modalStack[modalStack.length - 1] === id;
}

export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}

type Handler = (e: KeyboardEvent) => void;

interface Options {
  enabled?: boolean;
  /** Mặc định phím tắt bị bỏ qua khi có modal đang mở. Modal tự xử lý phím của nó qua `modalId`. */
  modalId?: number;
}

/**
 * Đăng ký phím tắt: `useHotkeys({ F2: () => …, 'Ctrl+K': () => … })`.
 * Tên phím theo KeyboardEvent.key; tiền tố Ctrl+/Shift+/Alt+ tuỳ chọn.
 * Handler luôn là bản mới nhất (không cần useCallback).
 */
export function useHotkeys(bindings: Record<string, Handler>, { enabled = true, modalId }: Options = {}): void {
  const ref = useRef(bindings);
  ref.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (modalId !== undefined ? !isTopModal(modalId) : hasOpenModal()) return;
      const combo = `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`;
      const handler = ref.current[combo] ?? ref.current[e.key];
      if (handler) {
        e.preventDefault();
        handler(e);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, modalId]);
}
