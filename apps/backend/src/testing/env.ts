import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Biến môi trường cho kiểm thử — import ĐẦU TIÊN trong file test, trước config.ts.
 * process.loadEnvFile không ghi đè biến đã có → các giá trị này thắng .env, test chạy giống nhau trên mọi máy.
 */
process.env['SEPAY_API_KEY'] = 'test-sepay-key-0123456789';
process.env['BILLING_BANK_BIN'] = '970436';
process.env['BILLING_ACCOUNT_NO'] = '0000111122';
process.env['BILLING_ACCOUNT_NAME'] = 'POS TEST';
process.env['SYNC_SETTLE_SECONDS'] = '0';
process.env['UPDATES_DIR'] = mkdtempSync(join(tmpdir(), 'pos-updates-'));
process.env['UPLOADS_DIR'] = mkdtempSync(join(tmpdir(), 'pos-uploads-'));
process.env['POS_RATE_PER_MIN'] = '100000'; // bộ test gọi /pos rất dày từ cùng IP — test riêng hạ ngưỡng bằng setPosRateLimit
