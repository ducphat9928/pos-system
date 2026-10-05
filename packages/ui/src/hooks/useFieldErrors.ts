import { useCallback, useState } from 'react';

/** Kết quả kiểm một ô: chuỗi = câu báo lỗi, rỗng / null / false = hợp lệ. */
type Rule = string | null | false | undefined;

/**
 * Lỗi theo từng ô của form — hiện dưới ô (Field error), KHÔNG khoá nút Lưu:
 * người dùng bấm Lưu → `check()` báo đỏ các ô sai; sửa ô nào thì gọi `clear(key)` để ẩn lỗi ô đó.
 * Lỗi từ máy chủ (zod issues → `fields`) đưa vào bằng `setErrors(fields)`.
 */
export function useFieldErrors<K extends string = string>() {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});

  /** Kiểm tất cả ô; trả true khi không có lỗi nào. */
  const check = useCallback((rules: Partial<Record<K, Rule>>): boolean => {
    const next: Partial<Record<K, string>> = {};
    for (const [k, v] of Object.entries(rules) as [K, Rule][]) if (v) next[k] = v;
    setErrors(next);
    return Object.keys(next).length === 0;
  }, []);

  const clear = useCallback((...keys: K[]) => {
    setErrors((e) => {
      if (!keys.some((k) => e[k])) return e;
      const next = { ...e };
      for (const k of keys) delete next[k];
      return next;
    });
  }, []);

  return { errors, setErrors: setErrors as (e: Partial<Record<K, string>>) => void, check, clear };
}
