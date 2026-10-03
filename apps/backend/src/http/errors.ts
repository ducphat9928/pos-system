import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

/** Lỗi nghiệp vụ có mã HTTP — message hiển thị thẳng cho người dùng (tiếng Việt). */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Không tìm thấy') => new HttpError(404, what);

/** Bọc handler async để lỗi được chuyển tới errorHandler. */
export function route(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

/** Ràng buộc unique → thông báo cho người dùng (không lộ tên kỹ thuật). */
const UNIQUE_MESSAGE: Record<string, string> = {
  tenants_code_key: 'Mã shop đã được dùng cho cửa hàng khác',
  plans_code_key: 'Mã gói đã tồn tại',
  admin_users_email_key: 'Email đã được dùng',
  subscriptions_one_live_uq: 'Cửa hàng đã có gói cước đang hiệu lực',
  pos_installations_tenant_id_device_id_key: 'Máy này đã được kích hoạt cho cửa hàng',
};

/** Postgres error code → thông báo dễ hiểu. */
function fromPg(err: { code?: string; constraint?: string }): HttpError | null {
  if (err.code === '23505') return new HttpError(409, UNIQUE_MESSAGE[err.constraint ?? ''] ?? 'Dữ liệu bị trùng');
  if (err.code === '23503') return new HttpError(409, 'Dữ liệu đang được tham chiếu hoặc tham chiếu không tồn tại');
  if (err.code === '23514') return new HttpError(400, `Dữ liệu không hợp lệ (${err.constraint ?? 'check'})`);
  if (err.code === '22P02') return new HttpError(400, 'Mã định danh không hợp lệ');
  return null;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'Dữ liệu không hợp lệ', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'JSON không hợp lệ' });
    return;
  }
  const pgErr = fromPg(err ?? {});
  if (pgErr) {
    res.status(pgErr.status).json({ error: pgErr.message });
    return;
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
};
