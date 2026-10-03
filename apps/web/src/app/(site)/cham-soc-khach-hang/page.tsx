import type { Metadata } from 'next';
import { BadgeCheck, Contact, Headset, History, KeyRound, MessageCircle, Undo2, Wrench } from 'lucide-react';
import { FeatureGrid, PageHero, Section, SectionHead, Split } from '../_components/Blocks';
import { HeroCustomers, MiniCard } from '../_components/Mockups';

export const metadata: Metadata = {
  title: 'Chăm sóc khách hàng — khách quen, bảo hành, đổi trả',
  description: 'Lưu khách theo số điện thoại ngay khi bán, xem lịch sử mua, bảo hành theo serial in trên bill, đổi trả hoàn tiền nhanh.',
};

export default function ChamSocKhachHangPage() {
  return (
    <>
      <PageHero
        eyebrow="Chăm sóc khách hàng"
        title={
          <>
            Nhớ từng <span className="site-accent">khách quen</span>, phục vụ nhanh hơn
          </>
        }
        text="Gõ số điện thoại là ra khách: lịch sử mua, bảo hành còn bao lâu. Đổi trả hoàn tiền vài chạm — khách hài lòng, quay lại mua tiếp."
        visual={<HeroCustomers />}
        secondary={{ href: '/bang-gia', label: 'Xem bảng giá' }}
      />

      <Section>
        <SectionHead title="Chăm sóc khách của bạn" text="Có sẵn trong mọi gói — không cần mua thêm phần mềm CRM." />
        <FeatureGrid
          cols={4}
          items={[
            { icon: Contact, title: 'Lưu khách khi bán', text: 'Gõ số điện thoại ngay trong giỏ hàng — khách mới tạo luôn, không phải mở màn khác.' },
            { icon: History, title: 'Lịch sử mua hàng', text: 'Xem khách đã mua gì, khi nào, ở máy nào — tư vấn đúng nhu cầu.' },
            { icon: BadgeCheck, title: 'Bảo hành theo serial', text: 'Serial / IMEI và hạn bảo hành in trên bill; tra serial là biết còn bảo hành không.', tag: 'Nâng cao' },
            { icon: Undo2, title: 'Đổi / trả hàng', text: 'Chọn món trả, hoàn tiền mặt hoặc chuyển khoản, hàng tự về kho; báo cáo trừ đúng.' },
          ]}
        />
      </Section>

      <Section tone="soft">
        <Split
          title="Bill rõ ràng, khách tin tưởng"
          text="Hoá đơn in tên shop, thu ngân, khách hàng, serial và hạn bảo hành từng món. Đơn chưa thanh toán in kèm mã VietQR để khách quét ngay trên giấy."
          points={['Tiếng Việt có dấu in chuẩn trên máy in nhiệt', 'In lại hoá đơn bất cứ lúc nào', 'Lời cảm ơn cuối bill tuỳ chỉnh theo shop']}
          visual={
            <MiniCard
              icon={BadgeCheck}
              title="Phiếu bảo hành trên bill"
              lines={[
                ['SSD Samsung 990 EVO', '1.200.000đ'],
                ['S/N', 'S7KGNJ0X123456'],
                ['Bảo hành', '36 tháng'],
                ['Đến ngày', '03/10/2029'],
              ]}
            />
          }
        />
      </Section>

      <Section>
        <SectionHead title="Chúng tôi chăm sóc bạn" text="Shop nhỏ không có IT — đã có chúng tôi." />
        <FeatureGrid
          cols={4}
          items={[
            { icon: Headset, title: 'Cài đặt từ xa', text: 'Kỹ thuật cài và hướng dẫn qua UltraViewer trong 10 phút.' },
            { icon: MessageCircle, title: 'Hỗ trợ qua Zalo', text: 'Nhắn là có người trả lời — không phải gọi tổng đài chờ máy.' },
            { icon: KeyRound, title: 'Mã mở khoá khẩn cấp', text: 'Quên gia hạn đúng lúc đông khách? Nhận mã mở khoá 72 giờ để bán tiếp.' },
            { icon: Wrench, title: 'Bảo hành thiết bị', text: 'Máy in, máy POS bảo hành theo hãng; kỹ thuật nhận máy và theo dõi đến khi trả.' },
          ]}
        />
      </Section>
    </>
  );
}
