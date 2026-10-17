import Link from 'next/link';
import {
  ArrowRight,
  Award,
  CalendarClock,
  ChartColumn,
  Check,
  Coffee,
  Database,
  KeyRound,
  MessageCircle,
  PawPrint,
  QrCode,
  ReceiptText,
  ScanBarcode,
  ShoppingBasket,
  Smartphone,
  TriangleAlert,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { formatVnd } from '@pos/ui/utils';
import { getPlans } from './_data';
import { FeatureGrid, PageHero, Section, SectionHead } from './_components/Blocks';
import { HeroPos } from './_components/Mockups';

/** Nỗi đau hằng ngày — viết bằng lời của chủ quán. */
const PAINS = [
  {
    icon: Wallet,
    title: '“Cuối ngày két lệch 50 nghìn, không biết lệch ở đơn nào.”',
    text: '11 giờ trưa, sáu ly dồn một lúc. Tay pha nước, tay bấm máy tính, ghi giấy, thối tiền. Tối ngồi cộng lại sổ thì số không khớp, mà cũng chẳng còn nhớ để dò.',
  },
  {
    icon: QrCode,
    title: '“Khách giơ điện thoại: em chuyển rồi nha.”',
    text: 'Bạn phải mở app ngân hàng, kéo tìm từng giao dịch trong khi người sau đứng chờ. Có khi tiền chưa về, có khi khách chuyển thiếu vài nghìn mà không ai để ý.',
  },
  {
    icon: TriangleAlert,
    title: '“Khách cầm lon pate lên mới thấy hết hạn.”',
    text: 'Hàng nằm sâu trong kệ, nhập lúc nào không ai nhớ. Phát hiện ra thì đã phải bỏ, mất tiền hàng và mất luôn lòng tin của khách.',
  },
];

/** Mở Hàng làm gì — mỗi mục là một hành động / kết quả cụ thể. */
const SOLUTIONS = [
  {
    icon: ScanBarcode,
    title: 'Một đơn tính xong trong vài giây',
    text: 'Bấm món trên lưới chọn nhanh hoặc quét mã vạch, nhấn F9 là xong, máy in bill tự chạy. Máy tự tính tiền thối và gợi ý sẵn mệnh giá khách hay đưa: 50.000, 100.000, 500.000.',
  },
  {
    icon: QrCode,
    title: 'Mã QR có sẵn số tiền, không phải dò app ngân hàng',
    text: 'Mỗi đơn hiện một mã VietQR kèm đúng số tiền và mã đơn, khách quét là chuyển đúng. Bật kết nối ngân hàng thì tiền về là đơn tự chuyển sang “đã thanh toán”, loa đọc to số tiền vừa nhận.',
  },
  {
    icon: CalendarClock,
    title: 'Báo trước hàng sắp hết hạn, sắp hết hàng',
    text: 'Nhập hàng kèm hạn dùng từng lô, đặt cảnh báo trước bao nhiêu ngày tuỳ món: sữa 3 ngày, hạt khô 30 ngày. Khi bán, máy trừ lô gần hết hạn trước và chặn luôn hàng đã quá hạn.',
  },
  {
    icon: Award,
    title: 'Khách quen có lý do quay lại',
    text: 'Khách trả 10.000đ được 1 điểm, đủ điểm thì trừ thẳng vào bill lần sau. Thẻ thành viên có mã QR gửi qua Zalo, voucher in ra phát tận tay, khách đưa là thu ngân quét.',
  },
];

/** Thêm những điều chủ shop hay hỏi trước khi dùng. */
const MORE = [
  { icon: ChartColumn, title: 'Biết giờ nào đông, món nào lời', text: 'Báo cáo lọc theo ngày, khung giờ và từng món. Nhìn là biết 7–9 giờ sáng bán được bao nhiêu ly, món nào bán nhiều mà lời ít.' },
  { icon: WifiOff, title: 'Rớt mạng vẫn bán', text: 'Dữ liệu nằm ngay trên máy bán hàng. Mất mạng cứ bán bình thường, có mạng lại máy tự gửi lên cloud.' },
  { icon: Smartphone, title: 'Máy tính, điện thoại, máy POS', text: 'Cùng một kho hàng, cùng một sổ sách. Đi vắng vẫn mở điện thoại xem hôm nay bán được bao nhiêu.' },
  { icon: Database, title: 'Dữ liệu là của bạn', text: 'Xuất Excel lúc nào cũng được. Ngưng dùng thì dữ liệu vẫn giữ trên cloud 12 tháng.' },
];

/** Ba nhóm khách chính. */
const INDUSTRIES = [
  { icon: Coffee, title: 'Quán cà phê, trà sữa', text: 'Chọn size, topping, ghi chú “ít đá” ngay lúc gọi món. Sơ đồ bàn, phiếu pha chế, tem dán ly, khách quét QR tại bàn tự gọi.' },
  { icon: ShoppingBasket, title: 'Tạp hoá, cửa hàng bán lẻ', text: 'Quét mã vạch bán nhanh, nhập kho theo lô, cảnh báo khi hàng còn dưới mức tối thiểu kèm gợi ý số lượng nên nhập.' },
  { icon: PawPrint, title: 'Pet shop', text: 'Pate, hạt, sữa, thuốc quản lý theo hạn dùng. Dịch vụ tắm, cắt tỉa bán không cần tồn kho. Khách nuôi lâu năm tích điểm, nhận voucher.' },
];

/** Cam kết ghi rõ — kiểm chứng được trước khi trả tiền. */
const PROMISES = [
  { value: '0đ', label: 'phí khởi tạo, cài từ xa miễn phí' },
  { value: '7 ngày', label: 'dùng thử, không cần thẻ ngân hàng' },
  { value: '7 ngày', label: 'bán liên tục khi mất mạng (gói chợ: 30 ngày)' },
  { value: '12 tháng', label: 'giữ dữ liệu sau khi ngưng dùng' },
];

/** So với phần mềm bán hàng thường gặp — không nêu tên nhãn hàng khác (Luật Quảng cáo cấm so sánh trực tiếp). */
const COMPARE = [
  { label: 'Phí khởi tạo', us: '0đ. Tự cài trong 3 phút, hoặc kỹ thuật cài từ xa', them: 'Thường 1–2 triệu đồng tiền “triển khai”' },
  { label: 'Gói rẻ nhất', us: 'Đã có in bill K80, VietQR, quản lý kho, báo cáo lãi / lỗ', them: 'Hay bị cắt bớt, phải lên gói đắt mới đủ dùng' },
  { label: 'Khi mất mạng', us: 'Vẫn bán, có mạng lại tự đồng bộ', them: 'Chạy trên web thì mất mạng là dừng bán' },
  { label: 'Nhận chuyển khoản', us: 'QR đúng số tiền từng đơn, hiện trên màn hình khách hoặc in trên bill', them: 'QR cố định, thu ngân mở app ngân hàng dò từng giao dịch' },
  { label: 'Hợp đồng', us: 'Đóng theo tháng, ngưng lúc nào cũng được', them: 'Hay yêu cầu đóng tối thiểu 6–12 tháng' },
  { label: 'Khi ngưng dùng', us: 'Giữ dữ liệu 12 tháng, xuất Excel lúc nào cũng được', them: 'Có nơi khoá dữ liệu ngay khi hết hạn' },
];

const STEPS = [
  { title: 'Để lại số điện thoại', text: 'Điền form hoặc nhắn Zalo. Bạn nhận mã kích hoạt dùng thử trong vài phút.' },
  { title: 'Cài máy hoặc mở điện thoại', text: 'Máy tính Windows cài trong 3 phút. Điện thoại chỉ cần đăng nhập.' },
  { title: 'Bán đơn đầu tiên', text: 'Thêm vài món (chụp ảnh, quét mã vạch), bấm bán, in bill. Mất chừng 10 phút.' },
];

export default async function Home() {
  const plans = await getPlans();
  const from = Math.min(...plans.map((p) => p.priceMonthly));
  // Gói năm rẻ nhất chia theo ngày, làm tròn lên trăm đồng: 990.000đ → “chưa tới 2.800đ/ngày”
  const perDay = Math.ceil(Math.min(...plans.map((p) => p.priceYearly)) / 365 / 100) * 100;
  return (
    <>
      <PageHero
        eyebrow="Cho quán cà phê, tiệm bán lẻ, pet shop"
        title={
          <>
            Đóng ca không cần <span className="site-accent">dò sổ, đếm lại tiền</span>
          </>
        }
        text="Mở Hàng tính tiền, in bill và tạo mã QR đúng số tiền cho từng đơn. Hết ca bạn có sẵn con số: bán bao nhiêu, lời bao nhiêu, két còn bao nhiêu tiền mặt."
        ctaLabel="Dùng thử 7 ngày miễn phí"
        visual={<HeroPos />}
        secondary={{ href: '/bang-gia', label: `Xem giá — từ ${formatVnd(from)}đ/tháng` }}
      />

      <div className="site-container">
        <div className="site-facts">
          <div>
            <b>0đ</b>
            <span>phí khởi tạo</span>
          </div>
          <div>
            <b>3 phút</b>
            <span>cài xong trên máy tính</span>
          </div>
          <div>
            <b>7 ngày</b>
            <span>dùng thử miễn phí</span>
          </div>
          <div>
            <b>
              <small>từ</small> {formatVnd(from)}đ
            </b>
            <span>mỗi tháng</span>
          </div>
        </div>
      </div>

      <Section tone="soft">
        <SectionHead title="Nghe có quen không?" text="Ba chuyện chủ quán kể với chúng tôi nhiều nhất." />
        <FeatureGrid items={PAINS} />
      </Section>

      <Section>
        <SectionHead title="Mở Hàng xử lý từng chuyện đó thế nào" text="Không cần học. Ai dùng được điện thoại là bán được ngay ca đầu." />
        <FeatureGrid items={SOLUTIONS} cols={2} />
      </Section>

      <Section tone="soft">
        <SectionHead title="Làm sẵn cho đúng loại cửa hàng của bạn" />
        <FeatureGrid items={INDUSTRIES} />
      </Section>

      <Section>
        <SectionHead title="Những điều chủ shop hay hỏi" />
        <FeatureGrid items={MORE} cols={4} />
      </Section>

      <Section tone="soft">
        <SectionHead title="Ghi rõ từ đầu, trước khi bạn trả đồng nào" text="Mấy con số dưới đây áp dụng cho mọi gói, không kèm điều kiện." />
        <div className="site-facts site-facts--promise">
          {PROMISES.map((p) => (
            <div key={p.label}>
              <b>{p.value}</b>
              <span>{p.label}</span>
            </div>
          ))}
        </div>
        <p className="site-vs__note">
          Gói rẻ nhất đóng theo năm là <b>chưa tới {formatVnd(perDay)}đ một ngày</b>, đã gồm cập nhật bản mới, hỗ trợ qua Zalo và sao lưu lên cloud.
        </p>
      </Section>

      <Section>
        <SectionHead title="So với phần mềm bán hàng thường gặp" text="Những chỗ chủ shop hay vướng, và cách Mở Hàng làm." />
        <div className="site-compare" role="table" aria-label="So sánh với phần mềm bán hàng khác">
          <div className="site-compare__row site-compare__row--head" role="row">
            <span role="columnheader">Tiêu chí</span>
            <span role="columnheader">Mở Hàng</span>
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
        <SectionHead title="Từ lúc đăng ký đến đơn đầu tiên: 3 bước" />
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
        <SectionHead title="Xem kỹ trước khi thử" />
        <div className="site-links">
          {[
            { href: '/bang-gia', icon: ReceiptText, title: 'Bảng giá', text: 'Đóng theo tháng, 6 tháng hoặc năm (tặng 2 tháng).' },
            { href: '/thiet-bi', icon: KeyRound, title: 'Thiết bị bán hàng', text: 'Máy in bill, máy POS, két tiền: gợi ý đúng bộ cho cửa hàng bạn.' },
            { href: '/hop-kenh', icon: Smartphone, title: 'Bán trên nhiều máy', text: 'Máy tính, điện thoại, máy POS, QR tại bàn dùng chung một kho.' },
            { href: '/cham-soc-khach-hang', icon: MessageCircle, title: 'Khách quen', text: 'Tích điểm, thẻ thành viên, voucher, lịch sử mua.' },
          ].map(({ href, icon: Icon, title, text }) => (
            <Link key={href} href={href} className="site-link-card">
              <span className="site-feature__icon">
                <Icon size={22} />
              </span>
              <b>{title}</b>
              <p>{text}</p>
              <span className="site-link-card__more">
                Xem chi tiết <ArrowRight size={16} />
              </span>
            </Link>
          ))}
        </div>
      </Section>
    </>
  );
}
