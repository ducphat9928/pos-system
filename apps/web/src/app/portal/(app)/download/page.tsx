import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Download, Globe, Monitor, Smartphone } from 'lucide-react';
import { Alert, Card, PageHeader } from '@pos/ui';
import { WEB_URL } from '@/lib/zalo';

export const metadata: Metadata = { title: 'Tải app' };
export const dynamic = 'force-dynamic';

const BACKEND_URL = (process.env['BACKEND_URL'] ?? 'http://localhost:4000').replace(/\/+$/, '');
const PUBLIC_BACKEND_URL = (process.env['PUBLIC_BACKEND_URL'] || BACKEND_URL).replace(/\/+$/, '');

interface Release {
  version: string;
  url: string;
  size: number | null;
}

async function fetchText(path: string): Promise<string | null> {
  try {
    const res = await fetch(BACKEND_URL + path, { cache: 'no-store', signal: AbortSignal.timeout(5_000) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Bản cài Windows mới nhất: latest.yml của electron-builder (nguồn generic, backend /updates). */
async function windowsRelease(): Promise<Release | null> {
  const yml = await fetchText('/updates/latest.yml');
  const version = yml?.match(/^version:\s*['"]?([^'"\s]+)/m)?.[1];
  const file = yml?.match(/^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m)?.[1];
  if (!version || !file) return null;
  const size = yml?.match(/^\s+size:\s*(\d+)/m)?.[1];
  return { version, url: `${PUBLIC_BACKEND_URL}/updates/${encodeURIComponent(file)}`, size: size ? Number(size) : null };
}

/** Bản APK mới nhất: android/latest.json (apps/mobile/scripts/publish-apk.mjs). */
async function androidRelease(): Promise<Release | null> {
  const raw = await fetchText('/updates/android/latest.json');
  try {
    const j = raw ? (JSON.parse(raw) as { version?: string; file?: string; size?: number }) : null;
    if (!j?.version || !j.file) return null;
    return { version: j.version, url: `${PUBLIC_BACKEND_URL}/updates/android/${encodeURIComponent(j.file)}`, size: j.size ?? null };
  } catch {
    return null;
  }
}

const mb = (bytes: number | null) => (bytes ? ` · ${(bytes / 1024 / 1024).toFixed(0)} MB` : '');

function DownloadButton({ release, label }: { release: Release | null; label: string }) {
  if (!release) return <Alert tone="info">Chưa có bản phát hành — liên hệ nhà cung cấp để nhận file cài.</Alert>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <a className="ui-btn ui-btn--primary" href={release.url} download>
        <Download size={17} />
        {label}
      </a>
      <span className="muted" style={{ fontSize: 12.5 }}>
        Phiên bản {release.version}
        {mb(release.size)}
      </span>
    </div>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
      {items.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
}

export default async function DownloadPage() {
  const [win, android] = await Promise.all([windowsRelease(), androidRelease()]);
  const webApp = `${WEB_URL}/app/`;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Tải app bán hàng" subtitle="Cài app cho máy tính tiền và điện thoại của cửa hàng. Dữ liệu tự đồng bộ giữa các máy." />
      <div className="download-grid">
        <Card
          title={
            <span className="row" style={{ gap: 8 }}>
              <Monitor size={18} /> Máy tính Windows
            </span>
          }
          description="Máy tính tiền tại quầy: in hoá đơn, két tiền, máy quét mã vạch. Bán được cả khi mất mạng."
        >
          <div className="stack" style={{ gap: 14 }}>
            <DownloadButton release={win} label="Tải bản cài Windows" />
            <Steps
              items={[
                'Mở file vừa tải, bấm Cài đặt (Windows 10/11).',
                'Mở app Mở Hàng, nhập mã kích hoạt dạng TÊNSHOP-XXXXXX.',
                <>
                  Chưa có mã? Gửi yêu cầu ở mục <Link href="/portal/support">Hỗ trợ</Link>, kèm mã máy hiện dưới ô nhập.
                </>,
              ]}
            />
          </div>
        </Card>

        <Card
          title={
            <span className="row" style={{ gap: 8 }}>
              <Smartphone size={18} /> Điện thoại / máy POS Android
            </span>
          }
          description="Bán hàng trên điện thoại, máy POS cầm tay (Sunmi…), in thẳng máy in Bluetooth."
        >
          <div className="stack" style={{ gap: 14 }}>
            <DownloadButton release={android} label="Tải app Android (APK)" />
            <Steps
              items={[
                'Mở link này trên điện thoại Android, tải file .apk.',
                'Mở file, cho phép “Cài ứng dụng không rõ nguồn” nếu máy hỏi.',
                'Đăng nhập bằng email chủ shop hoặc tài khoản thu ngân — máy tự kích hoạt.',
              ]}
            />
          </div>
        </Card>

        <Card
          title={
            <span className="row" style={{ gap: 8 }}>
              <Globe size={18} /> iPhone và trình duyệt
            </span>
          }
          description="Không cần cài: mở link trên Safari / Chrome rồi thêm vào màn hình chính."
        >
          <div className="stack" style={{ gap: 14 }}>
            <a className="ui-btn ui-btn--secondary" href={webApp} target="_blank" rel="noreferrer">
              <Globe size={17} />
              Mở app trên trình duyệt
            </a>
            <code style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{webApp}</code>
            <Steps
              items={[
                'iPhone: mở link trên Safari → nút Chia sẻ → “Thêm vào MH chính”.',
                'Android: mở trên Chrome → menu ⋮ → “Cài đặt ứng dụng”.',
                'Đăng nhập bằng email chủ shop hoặc tài khoản thu ngân.',
              ]}
            />
          </div>
        </Card>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Số máy dùng cùng lúc tuỳ theo gói cước. Tạo tài khoản cho thu ngân ở mục <Link href="/portal/staff">Nhân viên</Link>.
      </p>
    </div>
  );
}
