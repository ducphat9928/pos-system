import type { Metadata } from 'next';
import { Banknote, Bluetooth, Check, CupSoda, Monitor, Printer, ScanBarcode, ScrollText, Tag, TabletSmartphone, Wrench } from 'lucide-react';
import { formatVnd } from '@pos/ui/utils';
import { getPlans } from '../_data';
import { FeatureGrid, PageHero, Section, SectionHead } from '../_components/Blocks';
import { HeroDevices } from '../_components/Mockups';
import { SetupAdvisor } from '../_components/SetupAdvisor';

export const metadata: Metadata = {
  title: 'Thiết bị bán hàng — máy in bill, máy POS, két tiền',
  description: 'Thiết bị bán hàng bán đứt, bảo hành theo hãng: máy in bill K80, máy POS, két tiền, máy quét, máy in tem, giấy in nhiệt — gợi ý đúng bộ theo loại cửa hàng.',
};

const DEVICES = [
  { icon: Printer, title: 'Máy in hoá đơn K80 / K58', text: 'USB cho quầy, LAN để in phiếu bếp / bar. Tiếng Việt có dấu in chuẩn.' },
  { icon: Monitor, title: 'Máy POS cảm ứng', text: 'Màn hình chạm cho quầy thu ngân, chạy app Windows — bán bằng ngón tay.' },
  { icon: TabletSmartphone, title: 'Máy POS cầm tay Android', text: 'Máy Sunmi có máy in gắn sẵn — bán tận bàn, in bill ngay trên tay.' },
  { icon: Bluetooth, title: 'Máy in Bluetooth mini', text: 'Ghép với điện thoại để in bill khi bán lưu động, giao hàng.' },
  { icon: ScanBarcode, title: 'Máy quét mã vạch', text: 'Cắm USB là quét — hoặc dùng luôn camera điện thoại.' },
  { icon: Banknote, title: 'Két đựng tiền', text: 'Két kim loại nhiều ngăn tiền, cắm cổng két của máy in hoá đơn.' },
  { icon: Tag, title: 'Máy in tem mã vạch', text: 'In tem giá, mã vạch dán sản phẩm ngay từ danh sách hàng.' },
  { icon: CupSoda, title: 'Tem dán ly', text: 'Cafe, trà sữa: mỗi ly một tem — số đơn, bàn / mang đi, tên món, ghi chú. Tự in khi thanh toán / gửi bếp.' },
  { icon: ScrollText, title: 'Giấy in nhiệt, giấy tem', text: 'Giấy K80, K57, giấy tem các khổ, phụ kiện — đặt thêm là giao, hoá đơn chuyển khoản VietQR.' },
  { icon: Wrench, title: 'Lắp đặt & bảo hành', text: 'Kỹ thuật lắp đặt, bảo hành theo hãng — tra cứu bảo hành theo số serial máy.' },
];

const COMBOS = [
  {
    name: 'Tiết kiệm',
    note: 'Tận dụng laptop / PC sẵn có — tạp hoá, shop linh kiện',
    items: ['Máy in bill K80 USB', 'Ngăn kéo đựng tiền'],
    hardwarePrice: 1_350_000,
    plan: 'retail_basic',
  },
  {
    name: 'F&B / Spa đầy đủ',
    note: 'Quán cafe, quán ăn, spa',
    items: ['Máy POS cảm ứng', 'Máy in K80 LAN (in bếp / bar)', 'Két đựng tiền'],
    hardwarePrice: 4_800_000,
    plan: 'fnb_basic',
  },
];

export default async function ThietBiPage() {
  const plans = await getPlans();
  const byCode = new Map(plans.map((p) => [p.code, p]));
  return (
    <>
      <PageHero
        eyebrow="Thiết bị bán hàng"
        title={
          <>
            Đủ bộ thiết bị quầy, <span className="site-accent">bán đứt</span> — không thuê, không cọc
          </>
        }
        text="Máy in bill, máy POS, két tiền, máy quét mã vạch đã cài sẵn và chạy ngay với phần mềm. Bảo hành theo hãng, kỹ thuật lắp đặt và hướng dẫn sử dụng."
        visual={<HeroDevices />}
        secondary={{ href: '#goi-y', label: 'Gợi ý theo cửa hàng của bạn' }}
      />

      <Section>
        <SectionHead title="Thiết bị chạy được với phần mềm" text="Dùng lại thiết bị bạn đang có cũng được — máy in nhiệt ESC/POS, máy quét USB phổ biến đều chạy." />
        <FeatureGrid items={DEVICES} cols={4} />
      </Section>

      <Section id="goi-y" tone="soft">
        <SectionHead title="Gợi ý cấu hình cho cửa hàng của bạn" text="Chọn loại cửa hàng và quy mô — xem nên dùng gói nào, cần những thiết bị gì." />
        <SetupAdvisor plans={plans} />
      </Section>

      <Section id="combo">
        <SectionHead title="Combo khởi đầu" text="Thiết bị + 1 năm phần mềm. Bán đứt thiết bị, bảo hành theo hãng." />
        <div className="combo-grid">
          {COMBOS.map((c) => {
            const plan = byCode.get(c.plan);
            const software = plan?.priceYearly ?? 0;
            return (
              <div key={c.name} className="plan">
                <h3>{c.name}</h3>
                <p className="plan__desc">{c.note}</p>
                <div className="plan__price">
                  {formatVnd(c.hardwarePrice + software)}
                  <sup>đ</sup>
                </div>
                <div className="plan__save">Thiết bị {formatVnd(c.hardwarePrice)}đ + phần mềm 1 năm {formatVnd(software)}đ</div>
                <a href="#lien-he" className="site-btn site-btn--outline site-btn--block">
                  Nhận tư vấn
                </a>
                <ul className="plan__list">
                  {c.items.map((it) => (
                    <li key={it}>
                      <Check size={17} />
                      {it}
                    </li>
                  ))}
                  <li>
                    <Check size={17} />
                    {plan?.name ?? c.plan} — 1 năm
                  </li>
                </ul>
              </div>
            );
          })}
        </div>
      </Section>
    </>
  );
}
