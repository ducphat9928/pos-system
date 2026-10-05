import 'server-only';
import { backend } from '@/lib/backend';

/** Trang giới thiệu công khai (landing): bảng giá lấy từ backend, liên hệ từ .env. */

export interface PublicPlan {
  code: string;
  name: string;
  vertical: 'retail' | 'fnb';
  description: string | null;
  priceMonthly: number;
  priceSemiannual: number;
  priceYearly: number;
  limits: { maxPosDevices?: number | null; maxStaff?: number | null };
  features: Record<string, boolean>;
}

/** Giá dự phòng khi chưa kết nối được backend (BOOTSTRAPPED_POS_PLAN mục 2). */
const FALLBACK: PublicPlan[] = [
  { code: 'retail_basic', name: 'Bán lẻ Bình dân', vertical: 'retail', description: 'Bán hàng siêu tốc, in bill K80, VietQR động, quản lý kho, báo cáo lãi/lỗ', priceMonthly: 99000, priceSemiannual: 564000, priceYearly: 990000, limits: { maxPosDevices: 1 }, features: {} },
  { code: 'retail_pro', name: 'Bán lẻ Nâng cao', vertical: 'retail', description: 'Thêm quản lý Serial/IMEI, lô / hạn dùng, chấm công & tính lương', priceMonthly: 149000, priceSemiannual: 849000, priceYearly: 1490000, limits: { maxPosDevices: 3 }, features: { serialTracking: true } },
  { code: 'fnb_basic', name: 'F&B / Spa Cơ bản', vertical: 'fnb', description: 'Sơ đồ bàn/phòng, order tại bàn, in phiếu bếp/bar, quản lý thu chi', priceMonthly: 129000, priceSemiannual: 735000, priceYearly: 1290000, limits: { maxPosDevices: 1 }, features: {} },
  { code: 'fnb_pro', name: 'F&B / Spa Chuyên nghiệp', vertical: 'fnb', description: 'Đa quầy, tiền về tự xác nhận, loa đọc tiền, chấm công & tính lương nhân viên', priceMonthly: 189000, priceSemiannual: 1077000, priceYearly: 1890000, limits: { maxPosDevices: 3 }, features: {} },
];

export async function getPlans(): Promise<PublicPlan[]> {
  try {
    return await backend<PublicPlan[]>('/public/plans', { auth: false });
  } catch {
    return FALLBACK; // backend chưa chạy → bảng giá dự phòng
  }
}

/** Giá thấp nhất mỗi tháng (gói Bán lẻ Bình dân) — dùng ở tiêu đề các trang. */
export async function lowestMonthly(): Promise<number> {
  const plans = await getPlans();
  return Math.min(...plans.map((p) => p.priceMonthly));
}

export const contact = {
  phone: process.env['PUBLIC_CONTACT_PHONE'] ?? '',
  zalo: process.env['PUBLIC_CONTACT_ZALO'] ?? '',
};
