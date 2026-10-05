/**
 * pnpm db:seed — dữ liệu khởi đầu (chạy lại an toàn, KHÔNG ghi đè thứ đã chỉnh trên Admin):
 * - 4 gói cước theo docs/BOOTSTRAPPED_POS_PLAN.md
 * - Tài khoản Admin đầu tiên từ ADMIN_EMAIL / ADMIN_PASSWORD
 */
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../auth/password.js';
import { config } from '../config.js';
import type { planFeatures, planLimits } from '../modules/plans.js';
import { pool, withAdmin } from './pool.js';
import type { z } from 'zod';

type Features = z.infer<typeof planFeatures>;
type Limits = z.infer<typeof planLimits>;

const NONE: Features = {
  serialTracking: false,
  batchExpiry: false,
  cloudSync: true,
  bankWebhook: false,
  tts: false,
  zaloOa: false,
  tableMap: false,
  kitchenPrint: false,
  kds: false,
  recipes: false,
  commissions: false,
  qrOrder: false,
  payroll: false,
  timeBilling: false,
  reservations: false,
};

/** Giá 6 tháng: 6 × tháng − 5%, làm tròn nghìn (đề xuất — BOOTSTRAPPED_POS_PLAN mục 2). */
const semiannual = (monthly: number) => Math.round((monthly * 6 * 0.95) / 1000) * 1000;
/** Giá năm: 10 tháng (tặng 2 tháng). */
const yearly = (monthly: number) => monthly * 10;

const PLANS: { code: string; name: string; vertical: 'retail' | 'fnb'; monthly: number; description: string; limits: Limits; features: Features }[] = [
  {
    code: 'retail_basic',
    name: 'Bán lẻ Bình dân',
    vertical: 'retail',
    monthly: 99_000,
    description: 'Bán hàng siêu tốc, in bill K80, VietQR động, quản lý kho, báo cáo lãi/lỗ',
    limits: { maxPosDevices: 1, maxStaff: 0, maxProducts: null }, // chỉ tài khoản chủ shop
    features: NONE,
  },
  {
    code: 'retail_pro',
    name: 'Bán lẻ Nâng cao',
    vertical: 'retail',
    monthly: 149_000,
    description: 'Thêm Serial/IMEI, lô / hạn dùng, đa thiết bị, chấm công & tính lương nhân viên',
    limits: { maxPosDevices: 3, maxStaff: 10, maxProducts: null },
    features: { ...NONE, serialTracking: true, batchExpiry: true, bankWebhook: true, tts: true, zaloOa: true, payroll: true },
  },
  {
    code: 'fnb_basic',
    name: 'F&B / Spa Cơ bản',
    vertical: 'fnb',
    monthly: 129_000,
    description: 'Sơ đồ bàn/phòng, order tại bàn, khách quét QR gọi món, in phiếu bếp/bar, quản lý thu chi',
    limits: { maxPosDevices: 1, maxStaff: 5, maxProducts: null },
    features: { ...NONE, tableMap: true, kitchenPrint: true, qrOrder: true, timeBilling: true, reservations: true },
  },
  {
    code: 'fnb_pro',
    name: 'F&B / Spa Chuyên nghiệp',
    vertical: 'fnb',
    monthly: 189_000,
    description: 'Đa quầy, tiền về tự xác nhận, loa đọc tiền, chấm công & tính lương nhân viên',
    limits: { maxPosDevices: 3, maxStaff: 20, maxProducts: null },
    features: { ...NONE, tableMap: true, kitchenPrint: true, qrOrder: true, kds: true, recipes: true, commissions: true, bankWebhook: true, tts: true, payroll: true, timeBilling: true, reservations: true },
  },
];

export async function seed(): Promise<void> {
  await withAdmin(async (db) => {
    for (const [i, p] of PLANS.entries()) {
      const r = await db.query(
        `INSERT INTO plans (code, name, description, vertical, price_monthly, price_semiannual, price_yearly, limits, features, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (code) DO NOTHING`,
        [p.code, p.name, p.description, p.vertical, p.monthly, semiannual(p.monthly), yearly(p.monthly), p.limits, p.features, i],
      );
      console.log(r.rowCount ? `✓ Tạo gói ${p.code}` : `· Gói ${p.code} đã có — giữ nguyên`);
    }

    const exists = await db.query('SELECT 1 FROM admin_users WHERE lower(email) = lower($1)', [config.ADMIN_EMAIL]);
    if (exists.rowCount) {
      console.log(`· Admin ${config.ADMIN_EMAIL} đã có`);
    } else {
      if (config.ADMIN_PASSWORD.length < 10) throw new Error('ADMIN_PASSWORD trong .env phải ≥ 10 ký tự');
      await db.query("INSERT INTO admin_users (email, name, password_hash, role) VALUES ($1, 'Chủ hệ thống', $2, 'super_admin')", [
        config.ADMIN_EMAIL,
        await hashPassword(config.ADMIN_PASSWORD),
      ]);
      console.log(`✓ Tạo Admin ${config.ADMIN_EMAIL} (mật khẩu: ADMIN_PASSWORD trong .env)`);
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  seed()
    .then(() => pool.end())
    .catch((err) => {
      console.error('db:seed thất bại:', err.message);
      process.exit(1);
    });
}
