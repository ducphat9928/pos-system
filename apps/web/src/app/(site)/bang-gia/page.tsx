import type { Metadata } from 'next';
import { formatVnd } from '@pos/ui/utils';
import { getPlans } from '../_data';
import { Section, SectionHead } from '../_components/Blocks';
import { Pricing } from '../_components/Pricing';

export const metadata: Metadata = {
  title: 'Bảng giá — đóng theo tháng, không phí khởi tạo',
  description: 'Bảng giá phần mềm bán hàng: bán lẻ, linh kiện, F&B, spa. Đóng theo tháng, 6 tháng hoặc năm (tặng 2 tháng). Dùng thử 7 ngày miễn phí.',
};

const FAQ = [
  { q: 'Có mất phí khởi tạo / triển khai không?', a: 'Không. Bạn chỉ trả phí gói theo kỳ đã chọn. Kỹ thuật cài đặt từ xa miễn phí.' },
  { q: 'Hết hạn mà chưa kịp gia hạn thì sao?', a: 'Vẫn bán bình thường thêm 3 ngày ân hạn. Gặp sự cố đúng lúc khoá, nhắn Zalo để nhận mã mở khoá khẩn cấp 72 giờ.' },
  { q: 'Đổi gói được không?', a: 'Được — chọn gói mới khi gia hạn ngay trong app bán hàng, hoặc nhắn Zalo hỗ trợ; gói mới có hiệu lực ngay khi thanh toán.' },
  { q: 'Ngưng dùng thì dữ liệu đi đâu?', a: 'Dữ liệu là của bạn: trên cloud được bảo lưu 12 tháng kể từ ngày hết hạn, trước khi xoá có nhắn Zalo / SMS báo trước 30 ngày và 7 ngày. Dữ liệu trên máy bán hàng không bị xoá, xuất Excel bất cứ lúc nào.' },
  { q: 'Tiệm / quán tạm nghỉ một thời gian thì sao?', a: 'Tạm khoá dịch vụ, không phải đóng tiền những tháng nghỉ. Dữ liệu hàng hoá, khách hàng, sổ sách được giữ nguyên tới 12 tháng — khi mở lại tiệm chỉ cần gia hạn là bán tiếp ngay.' },
  { q: 'Một gói dùng được mấy máy?', a: 'Gói cơ bản 1 máy bán hàng, gói nâng cao / chuyên nghiệp tối đa 3 máy. Điện thoại đăng nhập bán hàng cũng tính là một máy.' },
];

export default async function BangGiaPage() {
  const plans = await getPlans();
  const from = Math.min(...plans.map((p) => p.priceMonthly));
  return (
    <>
      <section className="site-hero site-hero--compact">
        <div className="site-container">
          <span className="site-eyebrow">Bảng giá</span>
          <h1>
            Giá rõ ràng, <span className="site-accent">từ {formatVnd(from)}đ</span>/tháng
          </h1>
          <p>Không phí khởi tạo, không phí ẩn. Chọn ngành hàng và kỳ thanh toán phù hợp — dùng thử 7 ngày trước khi trả tiền.</p>
        </div>
      </section>

      <Section>
        <Pricing plans={plans} />
      </Section>

      <Section tone="soft">
        <SectionHead title="Câu hỏi thường gặp" />
        <div className="site-faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Section>
    </>
  );
}
