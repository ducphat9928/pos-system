import type { Metadata } from 'next';
import { Cloud, Laptop, LineChart, QrCode, RefreshCw, ShieldCheck, Smartphone, TabletSmartphone, Users } from 'lucide-react';
import { FeatureGrid, PageHero, Section, SectionHead, Split } from '../_components/Blocks';
import { HeroChannels, MiniCard } from '../_components/Mockups';

export const metadata: Metadata = {
  title: 'Bán hàng hợp kênh — máy tính, điện thoại, máy POS, QR tại bàn',
  description: 'Bán tại quầy trên máy tính, điện thoại hay máy POS cầm tay, khách tự gọi món qua QR — tồn kho, đơn hàng, khách hàng đồng bộ về một nơi.',
};

const CHANNELS = [
  { icon: Laptop, title: 'Máy tính tiền tại quầy', text: 'App Windows chạy nhanh, in bill K80, máy quét mã vạch cắm là dùng. Mất mạng vẫn bán.' },
  { icon: Smartphone, title: 'Điện thoại của chủ / thu ngân', text: 'Mở trình duyệt hoặc cài app — bán, quét mã bằng camera, thu VietQR ngay trên điện thoại.' },
  { icon: TabletSmartphone, title: 'Máy POS cầm tay Android', text: 'Bản APK in thẳng ra máy in gắn sẵn (Sunmi) hoặc máy in Bluetooth — bán tận bàn, tận xe.' },
  { icon: QrCode, title: 'Khách tự gọi món qua QR', text: 'Mỗi bàn một mã QR: khách xem thực đơn, gọi món trên điện thoại, quầy nhận đơn ngay.', tag: 'F&B' },
];

export default function HopKenhPage() {
  return (
    <>
      <PageHero
        eyebrow="Hợp kênh"
        title={
          <>
            Mọi điểm bán, <span className="site-accent">chung một kho</span> và một sổ sách
          </>
        }
        text="Bán ở quầy, trên điện thoại, máy POS cầm tay hay để khách tự gọi món qua QR — tồn kho, đơn hàng, khách hàng tự đồng bộ về một nơi. Chủ shop xem doanh thu mọi máy từ xa."
        visual={<HeroChannels />}
        secondary={{ href: '/bang-gia', label: 'Xem gói phù hợp' }}
      />

      <Section>
        <SectionHead title="Bán ở đâu cũng được" text="Thêm máy bán hàng chỉ cần đăng nhập — không cài đặt phức tạp, không mua thêm phần mềm." />
        <FeatureGrid items={CHANNELS} cols={4} />
      </Section>

      <Section tone="soft">
        <Split
          title="Tồn kho luôn đúng khi nhiều máy cùng bán"
          text="Mỗi máy ghi đơn ngay trên máy (bán nhanh, không chờ mạng) rồi đồng bộ lên cloud. Tồn kho tính lại từ phiếu nhập – xuất của tất cả các máy, nên không bao giờ lệch."
          points={['Trùng mã vạch / SKU giữa hai máy tự gộp về một sản phẩm', 'Mất mạng vài giờ vẫn bán, có mạng tự đẩy bù', 'Thông tin cửa hàng, tài khoản ngân hàng dùng chung mọi máy']}
          visual={
            <MiniCard
              icon={RefreshCw}
              title="Đồng bộ"
              lines={[
                ['Quầy 1 (máy tính)', 'Đã gửi hết'],
                ['Điện thoại chủ shop', 'Đã gửi hết'],
                ['Máy POS cầm tay', '3 đơn chờ gửi'],
                ['Lần cuối', '10:42 hôm nay'],
              ]}
            />
          }
        />
        <Split
          reverse
          title="Chủ shop xem mọi thứ từ xa"
          text="Cổng chủ cửa hàng trên web: doanh thu theo ngày, hàng đã bán, đơn của từng máy, chấm công và bảng lương nhân viên — không cần có mặt tại quầy."
          points={[
            'Doanh thu tuỳ chọn khoảng ngày, đã trừ hàng trả lại',
            'Tạo tài khoản thu ngân, khoá khi nghỉ việc',
            'Xem ai đang trong ca, chốt lương cuối tháng (gói Nâng cao / Chuyên nghiệp)',
            'Gia hạn gói, xem hoá đơn cước',
          ]}
          visual={
            <MiniCard
              icon={LineChart}
              title="Doanh thu tuần này"
              lines={[
                ['Thứ Hai', '3.120.000đ'],
                ['Thứ Ba', '2.870.000đ'],
                ['Thứ Tư', '4.250.000đ'],
                ['Tổng 3 ngày', '10.240.000đ'],
              ]}
            />
          }
        />
      </Section>

      <Section>
        <FeatureGrid
          cols={3}
          items={[
            { icon: Users, title: 'Nhân viên đăng nhập riêng', text: 'Mỗi thu ngân một tài khoản (hoặc đăng nhập Zalo) — đơn ghi đúng người bán.' },
            { icon: Cloud, title: 'Sao lưu tự động', text: 'Dữ liệu vừa nằm trên máy vừa có bản trên cloud — hỏng máy không mất dữ liệu.' },
            { icon: ShieldCheck, title: 'Tách biệt từng cửa hàng', text: 'Dữ liệu mỗi shop được tách riêng ở tầng cơ sở dữ liệu, không lẫn với shop khác.' },
          ]}
        />
      </Section>
    </>
  );
}
