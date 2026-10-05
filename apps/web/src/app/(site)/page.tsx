import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  ChartColumn,
  Check,
  Clock,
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
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { formatVnd } from '@pos/ui/utils';
import { getPlans } from './_data';
import { FeatureGrid, PageHero, Section, SectionHead, Split } from './_components/Blocks';
import { HeroPos, MiniCard } from './_components/Mockups';

/** Lý do cửa hàng nên chuyển từ sổ tay, máy tính bỏ túi sang phần mềm bán hàng. */
const NEEDS = [
  { icon: Clock, title: 'Tiết kiệm thời gian', text: 'Quét mã hoặc bấm món là tính tiền, in bill ngay — không cộng tay, không ghi sổ. Cuối ngày khỏi ngồi dò lại từng đơn.' },
  { icon: Wallet, title: 'Rõ ràng thu chi', text: 'Tiền bán hàng tự vào sổ quỹ; tiền nhập hàng, điện nước, mặt bằng ghi thêm một phiếu chi. Biết ngay tiền mặt, tiền chuyển khoản còn bao nhiêu.' },
  { icon: ChartColumn, title: 'Có báo cáo mỗi ngày', text: 'Doanh thu, lãi / lỗ, món bán chạy theo ngày, tuần, tháng — xem trên máy tính hoặc điện thoại, không cần đợi cuối tháng tổng kết.' },
  { icon: ShoppingBasket, title: 'Nắm chắc hàng tồn', text: 'Bán tới đâu trừ kho tới đó. Biết món nào còn, món nào sắp hết để nhập kịp, không ôm hàng thừa.' },
  { icon: QrCode, title: 'Không nhầm tiền', text: 'Máy tự tính tổng, tiền thối; mã VietQR đúng số tiền từng đơn — hết cảnh khách chuyển thiếu, thu ngân ghi nhầm.' },
  { icon: UserCheck, title: 'Vắng mặt vẫn yên tâm', text: 'Mỗi đơn, mỗi phiếu chi đều ghi rõ nhân viên nào làm. Chủ shop ở xa vẫn xem được tình hình bán hàng.' },
];

const REASONS = [
  { icon: BadgeCheck, title: 'Không phí khởi tạo', text: 'Không tốn 1–2 triệu tiền “triển khai”. Tự cài trong 3 phút, hoặc kỹ thuật cài từ xa giúp bạn.' },
  { icon: ReceiptText, title: 'Đóng theo tháng', text: 'Shop mới mở không phải bỏ cục tiền lớn. Đóng năm được tặng 2 tháng.' },
  { icon: QrCode, title: 'VietQR đúng số tiền', text: 'Mã QR tạo theo từng đơn, hiện trên màn hình hoặc in trên bill. Dùng kèm loa thanh toán của ngân hàng để nghe báo tiền về.' },
  { icon: WifiOff, title: 'Mất mạng vẫn bán', text: 'Dữ liệu nằm ngay trên máy bán hàng, có mạng lại tự đồng bộ lên cloud. Không bao giờ phải dừng bán.' },
  { icon: Smartphone, title: 'Bán trên mọi thiết bị', text: 'Máy tính tiền, điện thoại, máy POS cầm tay — cùng một kho hàng, cùng một sổ sách.' },
  { icon: Database, title: 'Dữ liệu là của bạn', text: 'Ngưng dùng vẫn được bảo lưu dữ liệu trên cloud 12 tháng, xuất Excel bất cứ lúc nào. Quá hạn vẫn có 3 ngày ân hạn.' },
];

/** Mua đứt một lần vs thuê bao theo tháng — cùng thứ tự khía cạnh ở hai cột. */
const BUYOUT = [
  'Trả trước vài triệu đồng một lần, chưa biết có hợp hay không',
  'Bản mới, tính năng mới thường phải trả thêm tiền nâng cấp',
  'Ngân hàng, cách thanh toán thay đổi — phần mềm cũ không theo kịp',
  'Thường chỉ hỗ trợ năm đầu, sau đó gọi kỹ thuật là tính phí',
  'Dữ liệu nằm trên một máy — hỏng ổ cứng là mất sổ sách',
  'Mua rồi thấy không hợp cũng không lấy lại được tiền',
  'Tiệm tạm đóng cửa thì tiền đã bỏ ra cũng nằm yên đó',
];
const SUBSCRIPTION = [
  'Đóng theo tháng, dùng thử 7 ngày miễn phí trước khi trả tiền',
  'Tự cập nhật bản mới, tính năng mới — không mất thêm đồng nào',
  'Luôn được cập nhật theo ngân hàng và cách thanh toán mới',
  'Hỗ trợ qua Zalo, cài đặt từ xa suốt thời gian dùng',
  'Dữ liệu tự đồng bộ lên cloud — đổi máy, hỏng máy vẫn còn đủ',
  'Không hợp thì ngưng, dữ liệu vẫn được bảo lưu 12 tháng và xuất Excel được',
  'Tạm nghỉ bán thì tạm khoá dịch vụ — mở lại tiệm / quán là bán tiếp với đủ dữ liệu cũ',
];

/** So với phần mềm bán hàng thường gặp — không nêu tên nhãn hàng khác (Luật Quảng cáo cấm so sánh trực tiếp). */
const COMPARE = [
  { label: 'Phí khởi tạo, triển khai', us: '0đ — tự cài 3 phút hoặc kỹ thuật cài từ xa miễn phí', them: 'Thường 1–2 triệu đồng tiền “triển khai”' },
  { label: 'Gói rẻ nhất', us: 'Đã đủ in bill K80, VietQR, quản lý kho, báo cáo lãi / lỗ', them: 'Hay bị cắt bớt tính năng, phải lên gói đắt mới đủ dùng' },
  { label: 'Khi mất mạng', us: 'Vẫn bán bình thường, có mạng lại tự đồng bộ', them: 'Nhiều phần mềm chạy trên web — mất mạng là dừng bán' },
  { label: 'Nhận chuyển khoản', us: 'Mã QR đúng số tiền từng đơn, hiện trên màn hình khách hoặc in trên bill', them: 'QR cố định, thu ngân phải mở app ngân hàng dò từng giao dịch' },
  { label: 'Chấm công, tính lương', us: 'Có sẵn trong gói Bán lẻ Nâng cao và F&B / Spa Chuyên nghiệp', them: 'Thường là tiện ích mua thêm hoặc phải dùng phần mềm khác' },
  { label: 'Ràng buộc hợp đồng', us: 'Không — đóng theo tháng, ngưng lúc nào cũng được', them: 'Hay yêu cầu đóng tối thiểu 6–12 tháng' },
  { label: 'Khi ngưng dùng', us: 'Bảo lưu dữ liệu trên cloud 12 tháng, báo trước khi xoá; xuất Excel bất cứ lúc nào', them: 'Có nơi khoá luôn dữ liệu khi hết hạn' },
  { label: 'Tạm nghỉ bán', us: 'Tạm khoá dịch vụ, dữ liệu giữ nguyên tới 12 tháng — mở lại tiệm / quán là gia hạn bán tiếp', them: 'Phải đăng ký lại, nhập lại hàng hoá từ đầu' },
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
  const plans = await getPlans();
  const from = Math.min(...plans.map((p) => p.priceMonthly));
  // Gói năm rẻ nhất chia theo ngày, làm tròn lên trăm đồng: 990.000đ → “chưa tới 2.800đ/ngày”
  const perDay = Math.ceil(Math.min(...plans.map((p) => p.priceYearly)) / 365 / 100) * 100;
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

      <Section tone="soft">
        <SectionHead
          title="Vì sao cửa hàng cần phần mềm Mở Hàng?"
          text="Ghi sổ tay, bấm máy tính chỉ ổn khi tiệm còn vắng. Đông khách là bắt đầu sót đơn, lệch tiền, không biết lời lỗ bao nhiêu."
        />
        <FeatureGrid items={NEEDS} />
      </Section>

      <Section>
        <SectionHead title="Vì sao chủ shop chọn chúng tôi" text="Đủ dùng cho việc bán hàng mỗi ngày — không thừa tính năng, không phí ẩn." />
        <FeatureGrid items={REASONS} />
      </Section>

      <Section tone="soft">
        <SectionHead
          title="Thuê bao theo tháng hay mua đứt một lần?"
          text="Mua đứt nghe có vẻ rẻ về lâu dài, nhưng phần mềm bán hàng cần được cập nhật và hỗ trợ mỗi ngày — trả theo tháng là trả cho việc đó."
        />
        <div className="site-vs">
          <div className="site-vs__col">
            <h3>Phần mềm mua đứt</h3>
            <ul>
              {BUYOUT.map((t) => (
                <li key={t}>
                  <X size={18} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="site-vs__col site-vs__col--good">
            <h3>Thuê bao theo tháng</h3>
            <ul>
              {SUBSCRIPTION.map((t) => (
                <li key={t}>
                  <Check size={18} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="site-vs__note">
          Tính thử: gói rẻ nhất đóng theo năm chỉ <b>chưa tới {formatVnd(perDay)}đ mỗi ngày</b> — rẻ hơn một ly trà đá, đã gồm cập nhật, hỗ trợ và sao lưu.
        </p>
      </Section>

      <Section>
        <SectionHead title="So với các phần mềm bán hàng khác" text="Những điểm chủ shop hay vướng khi dùng phần mềm khác — và cách chúng tôi làm." />
        <div className="site-compare" role="table" aria-label="So sánh với phần mềm bán hàng khác">
          <div className="site-compare__row site-compare__row--head" role="row">
            <span role="columnheader">Tiêu chí</span>
            <span role="columnheader">Phần mềm của chúng tôi</span>
            <span role="columnheader">Thường gặp ở nơi khác</span>
          </div>
          {COMPARE.map((r) => (
            <div key={r.label} className="site-compare__row" role="row">
              <b role="rowheader">{r.label}</b>
              <span role="cell" className="site-compare__us">
                <Check size={18} />
                {r.us}
              </span>
              <span role="cell" className="site-compare__them">
                {r.them}
              </span>
            </div>
          ))}
        </div>
        <p className="site-vs__note">So sánh dựa trên những điểm thường gặp ở phần mềm bán hàng trên thị trường; mỗi nhà cung cấp có chính sách riêng.</p>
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
