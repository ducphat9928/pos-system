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

// Thông báo mặc định của zod bằng tiếng Việt (“Quá lớn: mong đợi …”) thay vì tiếng Anh
z.config(z.locales.vi());

/** Tên ô hay gặp — ghép vào trước thông báo mặc định của zod để người dùng biết ô nào sai. */
const FIELD_LABEL: Record<string, string> = {
  name: 'Tên',
  phone: 'Số điện thoại',
  email: 'Email',
  password: 'Mật khẩu',
  address: 'Địa chỉ',
  position: 'Chức vụ',
  note: 'Ghi chú',
  message: 'Nội dung',
  startDate: 'Ngày vào làm',
  baseSalary: 'Lương tháng',
  rate: 'Đơn giá',
  allowance: 'Phụ cấp',
  standardDays: 'Số công chuẩn',
  price: 'Giá',
  amount: 'Số tiền',
  quantity: 'Số lượng',
  pin: 'PIN',
  accountNo: 'Số tài khoản',
};

/** Một lỗi zod → câu dễ hiểu; thông báo tự viết đã nêu tên ô (“Số điện thoại phải có …”) thì giữ nguyên. */
function issueText(path: string, message: string): string {
  const label = FIELD_LABEL[path.split('.').pop() ?? ''];
  return label && !message.toLowerCase().includes(label.toLowerCase()) ? `${label}: ${message}` : message;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof z.ZodError) {
    const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: issueText(i.path.join('.'), i.message) }));
    // `error` nêu luôn lỗi cụ thể — app / form chỉ hiện `error` vẫn cho người dùng biết sửa ô nào
    const error = issues.length === 0 ? 'Dữ liệu không hợp lệ' : issues.length === 1 ? issues[0]!.message : `${issues[0]!.message} (và ${issues.length - 1} lỗi khác)`;
    res.status(400).json({ error, issues });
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
