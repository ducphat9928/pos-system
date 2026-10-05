import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  // Số proxy đứng trước backend (Caddy = 1) để req.ip là IP thật của máy POS (giới hạn chống dò mã kích hoạt). 0 = chạy trực tiếp.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  PG_HOST: z.string().default('127.0.0.1'),
  PG_PORT: z.coerce.number().int().default(5432),
  PG_DATABASE: z.string().regex(/^[a-z_][a-z0-9_]*$/, 'Tên database chỉ gồm chữ thường, số, _').default('pos_system'),
  PG_SUPERUSER: z.string().default('postgres'),
  PG_SUPERUSER_PASSWORD: z.string().default(''),
  APP_DB_USER: z.string().regex(/^[a-z_][a-z0-9_]*$/).default('pos_app'),
  APP_DB_PASSWORD: z.string().min(16, 'APP_DB_PASSWORD phải ≥ 16 ký tự'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET phải ≥ 32 ký tự'),
  LICENSE_PRIVATE_KEY: z.string().min(64, 'Chưa có LICENSE_PRIVATE_KEY — chạy: pnpm --filter @pos/backend license:keygen'),
  // Tài khoản nhận tiền cước (VietQR trên hoá đơn INV…). Bỏ trống = chỉ thu tay.
  BILLING_BANK_BIN: z.string().regex(/^(\d{6})?$/, 'BILLING_BANK_BIN là mã BIN 6 số').default(''),
  BILLING_ACCOUNT_NO: z.string().regex(/^([0-9A-Za-z]{4,19})?$/, 'BILLING_ACCOUNT_NO không hợp lệ').default(''),
  BILLING_ACCOUNT_NAME: z.string().default(''),
  // API key webhook SePay (đặt trong my.sepay.vn → Webhook → "Xác thực: API Key"). Bỏ trống = tắt webhook.
  SEPAY_API_KEY: z.string().default(''),
  // Zalo ZNS (tin nhắn nhắc gia hạn / cảm ơn / quá hạn tới SĐT chủ shop). Bỏ trống = chỉ ghi vào hàng đợi, không gửi.
  // Cần Zalo OA đã xác thực + ứng dụng Zalo for Developers + mẫu ZNS đã được duyệt.
  ZALO_APP_ID: z.string().default(''),
  ZALO_APP_SECRET: z.string().default(''),
  /** Refresh token lần đầu lấy từ trang cấp quyền OA; sau đó hệ thống tự xoay vòng và lưu trong DB. */
  ZALO_REFRESH_TOKEN: z.string().default(''),
  // Đăng nhập Zalo: địa chỉ máy chủ OAuth / Graph của Zalo — chỉ đổi khi chạy thử với Zalo giả.
  ZALO_OAUTH_URL: z.url().default('https://oauth.zaloapp.com'),
  ZALO_GRAPH_URL: z.url().default('https://graph.zalo.me'),
  ZNS_TEMPLATE_RENEWAL: z.string().default(''),
  ZNS_TEMPLATE_PAID: z.string().default(''),
  ZNS_TEMPLATE_OVERDUE: z.string().default(''),
  ZNS_TEMPLATE_PURGE: z.string().default(''),
  // Thư mục chứa bản cài desktop cho tự cập nhật (latest.yml + .exe), phục vụ tại /updates. Đường dẫn tương đối tính từ apps/backend.
  UPDATES_DIR: z.string().default('updates'),
  // Ảnh lắp đặt / bảo hành thiết bị (UPLOADS_DIR/devices/<id>/). Đường dẫn tương đối tính từ apps/backend. Cần sao lưu cùng Postgres.
  UPLOADS_DIR: z.string().default('uploads'),
  // Địa chỉ web công khai (trang gọi món QR tại bàn: <PUBLIC_WEB_URL>/order/<mã>). Bỏ trống = chưa in được mã QR bàn.
  PUBLIC_WEB_URL: z.string().regex(/^(https?:\/\/[^\s/]+(:\d+)?)?$/, 'PUBLIC_WEB_URL dạng https://ten-mien.vn (không có / ở cuối)').default(''),
  // Địa chỉ công khai của backend (vd https://api.ten-mien.vn) — Zalo gọi về <PUBLIC_API_URL>/auth/zalo/callback. Bỏ trống = lấy theo request.
  PUBLIC_API_URL: z.string().regex(/^(https?:\/\/[^\s/]+(:\d+)?)?$/, 'PUBLIC_API_URL dạng https://api.ten-mien.vn (không có / ở cuối)').default(''),
  // SMS dự phòng qua eSMS.vn khi Zalo ZNS lỗi / chưa cấu hình. Bỏ trống = không gửi SMS.
  ESMS_API_KEY: z.string().default(''),
  ESMS_SECRET_KEY: z.string().default(''),
  /** Brandname CSKH đã đăng ký với eSMS (vd MOHANG). */
  ESMS_BRANDNAME: z.string().default(''),
  /** 1 = chế độ thử của eSMS (không gửi thật, không tính tiền). */
  ESMS_SANDBOX: z.stringbool().default(false),
  // Thông báo đẩy Firebase (FCM): app Android đọc loa báo tiền cả khi chạy nền / tắt màn hình. Đường dẫn file khoá
  // service account (tương đối từ apps/backend) hoặc nguyên nội dung JSON. Bỏ trống = tắt (app chỉ đọc khi đang mở).
  FCM_SERVICE_ACCOUNT: z.string().default(''),
  ADMIN_EMAIL: z.email().default('admin@pos.local'),
  ADMIN_PASSWORD: z.string().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Cấu hình .env không hợp lệ:\n' + parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}

export const config = parsed.data;
