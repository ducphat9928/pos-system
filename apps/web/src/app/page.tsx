import type { Metadata } from 'next';
import Link from 'next/link';
import { backend } from '@/lib/backend';
import { Landing, type PublicPlan } from './Landing';

export const metadata: Metadata = {
  title: 'POS bán hàng giá tốt — VietQR tự động, in bill K80, chạy cả khi mất mạng',
  description: 'Phần mềm bán hàng cho shop linh kiện, điện thoại, tạp hoá, F&B. Không phí khởi tạo, đóng theo tháng, VietQR tự gạch nợ.',
};

/** Giá dự phòng khi chưa kết nối được backend (BOOTSTRAPPED_POS_PLAN mục 2). */
const FALLBACK: PublicPlan[] = [
  { code: 'retail_basic', name: 'Bán lẻ Bình dân', vertical: 'retail', description: 'Bán hàng siêu tốc, in bill K80, VietQR động, quản lý kho, báo cáo lãi/lỗ', priceMonthly: 99000, priceSemiannual: 564000, priceYearly: 990000, limits: { maxPosDevices: 1 }, features: {} },
  { code: 'retail_pro', name: 'Bán lẻ Nâng cao', vertical: 'retail', description: 'Thêm quản lý Serial/IMEI, lô / hạn dùng, Zalo OA', priceMonthly: 149000, priceSemiannual: 849000, priceYearly: 1490000, limits: { maxPosDevices: 3 }, features: { serialTracking: true } },
  { code: 'fnb_basic', name: 'F&B / Spa Cơ bản', vertical: 'fnb', description: 'Sơ đồ bàn/phòng, order tại bàn, in phiếu bếp/bar, quản lý thu chi', priceMonthly: 129000, priceSemiannual: 735000, priceYearly: 1290000, limits: { maxPosDevices: 1 }, features: {} },
  { code: 'fnb_pro', name: 'F&B / Spa Chuyên nghiệp', vertical: 'fnb', description: 'Định lượng nguyên vật liệu, màn hình bếp (KDS), hoa hồng thợ/KTV', priceMonthly: 189000, priceSemiannual: 1077000, priceYearly: 1890000, limits: { maxPosDevices: 3 }, features: {} },
];

export default async function Home() {
  let plans = FALLBACK;
  try {
    plans = await backend<PublicPlan[]>('/public/plans', { auth: false });
  } catch {
    /* backend chưa chạy → dùng bảng giá dự phòng */
  }
  return (
    <>
      <Landing plans={plans} contactPhone={process.env['PUBLIC_CONTACT_PHONE'] ?? ''} contactZalo={process.env['PUBLIC_CONTACT_ZALO'] ?? ''} />
      <footer className="landing__footer">
        <span>© {new Date().getFullYear()} POS Linh kiện</span>
        <span className="row" style={{ gap: 16 }}>
          <Link href="/portal/login">Cổng chủ cửa hàng</Link>
          <Link href="/login">Quản trị</Link>
        </span>
      </footer>
    </>
  );
}
