import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Download, Globe, Monitor, Smartphone } from 'lucide-react';
import { QrImage } from '@pos/ui';
import { androidRelease, formatSize, windowsRelease, type Release } from '@/lib/releases';
import { WEB_URL } from '@/lib/zalo';
import { PageHero, Section, SectionHead } from '../_components/Blocks';

export const metadata: Metadata = {
  title: 'Tải app bán hàng — Windows, Android, iPhone',
  description: 'Tải app bán hàng cho máy tính tiền Windows, điện thoại và máy POS Android (APK); iPhone dùng ngay trên Safari. Một tài khoản, dữ liệu tự đồng bộ giữa các máy.',
};
// Luôn lấy bản mới nhất backend đang phục vụ ở /updates
export const dynamic = 'force-dynamic';

function DownloadAction({ release, label }: { release: Release | null; label: string }) {
  if (!release) return <p className="site-download__none">Sắp có — để lại số điện thoại ở mục Dùng thử, chúng tôi gửi file cài.</p>;
  return (
    <div className="site-download__action">
      <a className="site-btn site-btn--primary site-btn--block" href={release.url} download>
        <Download size={18} />
        {label}
      </a>
      <span className="site-download__meta">
        Phiên bản {release.version}
        {formatSize(release.size)}
      </span>
    </div>
  );
}

function DownloadCard({ icon, title, text, action, steps }: { icon: ReactNode; title: string; text: string; action: ReactNode; steps: string[] }) {
  return (
    <div className="site-feature site-download">
      <span className="site-feature__icon">{icon}</span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
      <ol className="site-download__steps">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </div>
  );
}

export default async function TaiAppPage() {
  const [win, android] = await Promise.all([windowsRelease(), androidRelease()]);
  const webApp = `${WEB_URL}/app/`;
  // Quét từ màn hình máy tính: có APK thì tải thẳng, chưa có thì mở bản web
  const qr = android ? { value: android.url, label: 'Quét bằng điện thoại Android để tải app' } : { value: webApp, label: 'Quét để mở app trên điện thoại' };

  return (
    <>
      <PageHero
        eyebrow="Tải app"
        title={
          <>
            Bán hàng trên <span className="site-accent">máy tính và điện thoại</span> — chung một tài khoản
          </>
        }
        text="Cài app cho máy tính tiền tại quầy, điện thoại hoặc máy POS cầm tay. Đơn hàng, tồn kho, doanh thu tự đồng bộ giữa các máy — mất mạng vẫn bán."
        visual={
          <div className="site-qr-card">
            <QrImage value={qr.value} size={200} alt={qr.label} />
            <p>{qr.label}</p>
          </div>
        }
        secondary={{ href: '#tai-ve', label: 'Chọn bản phù hợp' }}
      />

      <Section id="tai-ve" tone="soft">
        <SectionHead title="Chọn bản cho thiết bị của bạn" text="Đăng nhập bằng email chủ shop hoặc tài khoản thu ngân. Chưa có tài khoản? Bấm Dùng thử miễn phí." />
        <div className="site-features site-features--3">
          <DownloadCard
            icon={<Monitor size={22} />}
            title="Máy tính Windows"
            text="Máy tính tiền tại quầy: in hoá đơn, két tiền, máy quét mã vạch."
            action={<DownloadAction release={win} label="Tải bản cài Windows" />}
            steps={['Mở file vừa tải, bấm Cài đặt (Windows 10/11).', 'Mở app, nhập mã kích hoạt hoặc đăng nhập tài khoản chủ shop.']}
          />
          <DownloadCard
            icon={<Smartphone size={22} />}
            title="Điện thoại / máy POS Android"
            text="Bán trên điện thoại, máy POS cầm tay (Sunmi…), in thẳng máy in Bluetooth."
            action={<DownloadAction release={android} label="Tải app Android (APK)" />}
            steps={[
              'Mở link trên điện thoại Android, tải file .apk.',
              'Mở file, cho phép “Cài ứng dụng không rõ nguồn” nếu máy hỏi.',
              'Đăng nhập — máy tự kích hoạt.',
            ]}
          />
          <DownloadCard
            icon={<Globe size={22} />}
            title="iPhone và trình duyệt"
            text="Không cần cài: mở trên Safari / Chrome rồi thêm vào màn hình chính."
            action={
              <div className="site-download__action">
                <a className="site-btn site-btn--outline site-btn--block" href="/app/" target="_blank" rel="noreferrer">
                  <Globe size={18} />
                  Mở app trên trình duyệt
                </a>
                <span className="site-download__meta">{webApp}</span>
              </div>
            }
            steps={['iPhone: Safari → nút Chia sẻ → “Thêm vào MH chính”.', 'Android: Chrome → menu ⋮ → “Cài đặt ứng dụng”.']}
          />
        </div>
      </Section>
    </>
  );
}
