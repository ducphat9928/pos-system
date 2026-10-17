import type { Response } from 'express';
import { z } from 'zod';

/** Bỏ qua bao nhiêu dòng — đi kèm `limit` ở các API danh sách để Web Admin phân trang. */
export const offsetParam = z.coerce.number().int().min(0).default(0);

/** Tổng số dòng khớp bộ lọc (chưa cắt limit/offset) — trả qua header để giữ nguyên dạng JSON cũ. */
export function setTotal(res: Response, total: number): void {
  res.setHeader('X-Total-Count', String(total));
}
