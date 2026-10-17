import Link from 'next/link';
import { ArrowRight, Clock, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { BRAND } from '@pos/shared-types';
import { BrandMark } from '@pos/ui';
import type { SupportInfo } from '@/lib/support';
import { LeadForm } from './LeadForm';
import { LeadModal } from './LeadModal';
import { TABS } from './tabs';

/** Khối "Dùng thử" cuối trang + hộp đăng ký (mọi nút Dùng thử / #lien-he mở hộp) + chân trang — liên hệ lấy từ Admin → Hồ sơ nhà cung cấp. */
export function SiteFooter({ support }: { support: SupportInfo }) {
  const { phone, zalo, email, address, hours, facebook } = support;
  return (
    <>
      <section id="lien-he" className="site-cta">
        <div className="site-container site-cta__inner">
          <div>
            <h2>Thử 7 ngày. Không hợp thì thôi.</h2>
            <p>
              Để lại số điện thoại, chúng tôi gửi mã kích hoạt và cài từ xa cho bạn trong 10 phút. Không cần thẻ ngân hàng, không ký hợp đồng. Hết 7 ngày
              mà chưa muốn dùng tiếp thì bạn không phải làm gì cả, cũng không có khoản nào tự trừ. Cần báo giá máy in, máy POS cũng điền luôn ở đây.
            </p>
            <div className="site-cta__actions">
            {zalo && (
              <a className="site-btn site-btn--white site-btn--lg" href={zalo} target="_blank" rel="noreferrer">
                <MessageCircle size={20} /> Nhắn Zalo
              </a>
            )}
            {phone && (
              <a className="site-btn site-btn--ghost-white site-btn--lg" href={`tel:${phone.replace(/\s/g, '')}`}>
                <Phone size={20} /> {phone}
              </a>
            )}
            {!phone && !zalo && <span className="site-cta__note">(Điền hotline / Zalo ở Admin → Hồ sơ nhà cung cấp)</span>}
            </div>
          </div>
          <LeadForm support={{ phone, zalo }} />
        </div>
      </section>

      <LeadModal support={{ phone, zalo }} />

      <footer className="site-footer">
        <div className="site-container site-footer__inner">
          <div className="site-footer__brand">
            <span className="site-brand">
              <BrandMark size={36} />
              <span className="site-brand__name">
                Mở<b>Hàng</b>
              </span>
            </span>
            <p>Phần mềm bán hàng cho quán cà phê, tiệm bán lẻ, pet shop. Tính tiền, in bill, QR đúng số tiền, mất mạng vẫn bán.</p>
          </div>
          <div className="site-footer__col">
            <h4>Giới thiệu</h4>
            {TABS.map((t) => (
              <Link key={t.href} href={t.href}>
                {t.label}
              </Link>
            ))}
          </div>
          <div className="site-footer__col">
            <h4>Đăng nhập</h4>
            <Link href="/portal/login">Cổng chủ cửa hàng</Link>
            <a href="/app/">Bán hàng trên điện thoại</a>
            <Link href="/login">Quản trị hệ thống</Link>
          </div>
          <div className="site-footer__col">
            <h4>Liên hệ</h4>
            {phone && (
              <a href={`tel:${phone.replace(/\s/g, '')}`}>
                <Phone size={14} /> {phone}
              </a>
            )}
            {zalo && (
              <a href={zalo} target="_blank" rel="noreferrer">
                <MessageCircle size={14} /> Zalo hỗ trợ
              </a>
            )}
            {email && (
              <a href={`mailto:${email}`}>
                <Mail size={14} /> {email}
              </a>
            )}
            {address && (
              <span className="site-footer__info">
                <MapPin size={14} /> {address}
              </span>
            )}
            {hours && (
              <span className="site-footer__info">
                <Clock size={14} /> {hours}
              </span>
            )}
            {facebook && (
              <a href={facebook} target="_blank" rel="noreferrer">
                Facebook
              </a>
            )}
            <a href="#lien-he">
              Dùng thử miễn phí <ArrowRight size={14} />
            </a>
          </div>
        </div>
        <div className="site-container site-footer__copy">© {new Date().getFullYear()} {BRAND.name} · {BRAND.slogan}</div>
      </footer>
    </>
  );
}
