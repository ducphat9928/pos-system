import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Coffee,
  Cpu,
  Database,
  KeyRound,
  MessageCircle,
  QrCode,
  ReceiptText,
  Scissors,
  ShoppingBasket,
  Smartphone,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { formatVnd } from '@pos/ui/utils';
import { lowestMonthly } from './_data';
import { FeatureGrid, PageHero, Section, SectionHead, Split } from './_components/Blocks';
import { HeroPos, MiniCard } from './_components/Mockups';

const REASONS = [
  { icon: BadgeCheck, title: 'Không phí khởi tạo', text: 'Không tốn 1–2 triệu tiền “triển khai”. Tự cài trong 3 phút, hoặc kỹ thuật cài từ xa giúp bạn.' },
  { icon: ReceiptText, title: 'Đóng theo tháng', text: 'Shop mới mở không phải bỏ cục tiền lớn. Đóng năm được tặng 2 tháng.' },
  { icon: QrCode, title: 'VietQR đúng số tiền', text: 'Mã QR tạo theo từng đơn. Gói Nâng cao: tiền về là đơn tự xác nhận, loa đọc “Đã nhận … đồng”.' },
  { icon: WifiOff, title: 'Mất mạng vẫn bán', text: 'Dữ liệu nằm ngay trên máy bán hàng, có mạng lại tự đồng bộ lên cloud. Không bao giờ phải dừng bán.' },
  { icon: Smartphone, title: 'Bán trên mọi thiết bị', text: 'Máy tính tiền, điện thoại, máy POS cầm tay — cùng một kho hàng, cùng một sổ sách.' },
  { icon: Database, title: 'Dữ liệu là của bạn', text: 'Xuất Excel bất cứ lúc nào, kể cả khi ngưng dùng. Quá hạn vẫn có 3 ngày ân hạn.' },
];

const INDUSTRIES = [
  { icon: Cpu, title: 'Linh kiện, điện thoại', text: 'Quản lý Serial / IMEI, bảo hành in trên bill, tra cứu bảo hành theo serial.' },
  { icon: ShoppingBasket, title: 'Tạp hoá, mỹ phẩm', text: 'Quét mã vạch bán nhanh, lô / hạn dùng, bán theo lô hết hạn trước.' },
  { icon: Coffee, title: 'Quán cafe, trà sữa, quán ăn', text: 'Sơ đồ bàn, in phiếu bếp / bar, tem dán ly cho từng món, khách quét QR tại bàn tự gọi món.' },
  { icon: Scissors, title: 'Spa, nail, salon', text: 'Bán dịch vụ không cần tồn kho, lưới chọn nhanh, sơ đồ ghế, chấm công thợ.' },
];

const STEPS = [
  { title: 'Để lại số điện thoại', text: 'Điền form bên dưới hoặc nhắn Zalo — nhận mã kích hoạt dùng thử 7 ngày trong vài phút.' },
  { title: 'Cài app hoặc mở trên điện thoại', text: 'Máy tính Windows cài trong 3 phút; điện thoại chỉ cần đăng nhập.' },
  { title: 'Bán ngay', text: 'Thêm sản phẩm (chụp ảnh, quét mã vạch), in bill, nhận chuyển khoản — xong.' },
];

export default async function Home() {
  const from = await lowestMonthly();
  return (
    <>
      <PageHero
        eyebrow="Phần mềm bán hàng cho shop nhỏ"
        title={
          <>
            Bán nhanh, thu tiền chuẩn, <span className="site-accent">giá chỉ từ {formatVnd(from)}đ</span>/tháng
          </>
        }
        text="In bill K80, VietQR đúng số tiền, mất mạng vẫn bán. Dùng trên máy tính tiền, điện thoại và máy POS — không phí khởi tạo, dùng thử 7 ngày miễn phí."
        visual={<HeroPos />}
        secondary={{ href: '/bang-gia', label: 'Xem bảng giá' }}
      />

      <div className="site-container">
        <div className="site-facts">
          <div>
            <b>0đ</b>
            <span>phí khởi tạo</span>
          </div>
          <div>
            <b>3 phút</b>
            <span>cài đặt xong</span>
          </div>
          <div>
            <b>7 ngày</b>
            <span>dùng thử miễn phí</span>
          </div>
          <div>
            <b>
              <small>chỉ từ</small> {formatVnd(from)}đ
            </b>
            <span>mỗi tháng</span>
          </div>
        </div>
      </div>

      <Section>
        <SectionHead title="Vì sao chủ shop chọn chúng tôi" text="Đủ dùng cho việc bán hàng mỗi ngày — không thừa tính năng, không phí ẩn." />
        <FeatureGrid items={REASONS} />
      </Section>

      <Section tone="soft">
        <SectionHead title="Hợp với ngành của bạn" text="Một phần mềm, bật đúng tính năng cho từng loại cửa hàng." />
        <FeatureGrid items={INDUSTRIES} cols={4} />
      </Section>

      <Section>
        <Split
          title="Quản lý nhân viên: chấm công, tính lương"
          text={
            <>
              Nhân viên bấm tên mình trên máy bán hàng, nhập PIN là vào ca / ra ca. Cuối tháng phần mềm tự ra bảng lương — chủ shop chỉ việc chốt và
              in phiếu lương. <b>Có trong gói Bán lẻ Nâng cao và F&B / Spa Chuyên nghiệp.</b>
            </>
          }
          points={[
            'Lương tháng theo công, lương ngày hoặc lương giờ — mỗi người một cách',
            'Ngày làm từ 4 giờ = 1 công, ít hơn = nửa công; quên chấm thì chủ shop thêm công',
            'Phụ cấp, thưởng, phạt, ứng lương cộng trừ tự động',
            'Chốt lương, đánh dấu đã trả, in phiếu lương có chỗ ký',
          ]}
          visual={
            <MiniCard
              icon={UserCheck}
              title="Phiếu lương tháng 10"
              lines={[
                ['Nguyễn Thị Lan · thu ngân', '26 công'],
                ['Lương tháng', '6.500.000đ'],
                ['Phụ cấp + thưởng', '+800.000đ'],
                ['Thực lĩnh', '7.300.000đ'],
              ]}
            />
          }
        />
      </Section>

      <Section tone="soft">
        <SectionHead title="Bắt đầu trong 3 bước" />
        <ol className="site-steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="site-steps__num">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section>
        <SectionHead title="Tìm hiểu thêm" text="Xem chi tiết từng phần trước khi dùng thử." />
        <div className="site-links">
          {[
            { href: '/hop-kenh', icon: Smartphone, title: 'Hợp kênh', text: 'Máy tính, điện thoại, máy POS, QR tại bàn — chung một kho.' },
            { href: '/bang-gia', icon: ReceiptText, title: 'Bảng giá', text: 'Đóng theo tháng, 6 tháng hoặc năm (tặng 2 tháng).' },
            { href: '/thiet-bi', icon: KeyRound, title: 'Thiết bị bán hàng', text: 'Máy in bill, máy POS, két tiền, giấy in — gợi ý đúng bộ cho cửa hàng bạn.' },
            { href: '/cham-soc-khach-hang', icon: MessageCircle, title: 'Chăm sóc khách hàng', text: 'Khách quen, lịch sử mua, bảo hành, đổi trả.' },
          ].map(({ href, icon: Icon, title, text }) => (
            <Link key={href} href={href} className="site-link-card">
              <span className="site-feature__icon">
                <Icon size={22} />
              </span>
              <b>{title}</b>
              <p>{text}</p>
              <span className="site-link-card__more">
                Xem thêm <ArrowRight size={16} />
              </span>
            </Link>
          ))}
        </div>
      </Section>
    </>
  );
}
