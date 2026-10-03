import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Menu, ReceiptText, ShoppingCart } from 'lucide-react';
import { Alert, Button, useToast } from '@pos/ui';
import type { LicenseState, ShopSettings } from '@shared/ipc';
import { pos, posEvents, workerReady } from './api';
import type { PosUser } from './rpc';
import { HomeScreen } from './screens/HomeScreen';
import { LoginScreen } from './screens/LoginScreen';
import { OrdersScreen } from './screens/OrdersScreen';
import { ReportScreen } from './screens/ReportScreen';
import { SalesScreen } from './screens/SalesScreen';
import { rememberedServer, takeZaloParams } from './zalo';

/** Vừa quay về từ Zalo (?zalo_ticket= / zalo_error / zalo_linked) — đọc một lần lúc mở trang. */
const zaloReturn = takeZaloParams();

/** Trình duyệt thiếu thứ app cần (OPFS, Worker module) → báo rõ thay vì màn trắng. */
function unsupportedReason(): string | null {
  if (!window.isSecureContext) return 'App cần mở bằng địa chỉ https:// để lưu dữ liệu trên máy.';
  if (!('storage' in navigator) || typeof navigator.storage.getDirectory !== 'function') {
    return 'Trình duyệt này chưa hỗ trợ lưu dữ liệu ngoại tuyến. Hãy dùng Chrome (Android) hoặc Safari 16.4+ (iPhone).';
  }
  return null;
}

type Tab = 'sell' | 'orders' | 'report' | 'more';

const TABS: { id: Tab; label: string; icon: typeof ShoppingCart }[] = [
  { id: 'sell', label: 'Bán hàng', icon: ShoppingCart },
  { id: 'orders', label: 'Đơn hàng', icon: ReceiptText },
  { id: 'report', label: 'Báo cáo', icon: BarChart3 },
  { id: 'more', label: 'Thêm', icon: Menu },
];

export function App() {
  const [fatal, setFatal] = useState<string | null>(unsupportedReason);
  const [license, setLicense] = useState<LicenseState | null>(null);
  const [zaloError, setZaloError] = useState<string | null>(zaloReturn.error);
  const toast = useToast();

  const reload = useCallback(async () => setLicense(await pos.license.get()), []);

  useEffect(() => {
    if (fatal) return;
    workerReady.then(
      () => {
        if (zaloReturn.ticket) {
          const ticket = zaloReturn.ticket;
          zaloReturn.ticket = null; // StrictMode chạy effect hai lần — ticket chỉ dùng được một lần
          void pos.license
            .zaloRedeem(ticket, rememberedServer())
            .then(setLicense, (err: Error) => {
              setZaloError(err.message);
              void reload();
            });
        } else void reload();
        if (zaloReturn.linked) {
          zaloReturn.linked = false;
          toast.success('Đã liên kết Zalo');
        }
        // Xin trình duyệt giữ dữ liệu, không tự xoá khi máy đầy bộ nhớ
        void navigator.storage.persist?.().catch(() => undefined);
      },
      (err: Error) => setFatal(err.message),
    );
    return posEvents.onLicenseChanged(() => void reload());
  }, [fatal, reload, toast]);

  if (fatal) {
    return (
      <div className="m-center">
        <Alert>{fatal}</Alert>
        <Button variant="secondary" onClick={() => location.reload()}>
          Tải lại
        </Button>
      </div>
    );
  }
  if (!license) return <div className="m-center m-muted">Đang mở dữ liệu…</div>;
  if (license.status !== 'active') return <LoginScreen license={license} onDone={setLicense} initialError={zaloError} />;
  return <Shell license={license} onLicense={setLicense} />;
}

function Shell({ license, onLicense }: { license: Extract<LicenseState, { status: 'active' }>; onLicense: (s: LicenseState) => void }) {
  const [tab, setTab] = useState<Tab>('sell');
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [user, setUser] = useState<PosUser | null>(null);

  useEffect(() => {
    void pos.license.user().then(setUser);
    void pos.settings.get().then((s) =>
      // Máy mới: tên in trên bill lấy tạm tên cửa hàng đăng ký
      setSettings(s.shopName ? s : { ...s, shopName: license.claims.tenant.name }),
    );
  }, [license.claims.tenant.name]);

  if (!settings) return <div className="m-center m-muted">Đang tải…</div>;
  // Máy kích hoạt bằng mã (không có người đăng nhập) coi như chủ shop
  const isOwner = !user || user.role === 'owner';

  return (
    <div className="m-shell">
      <main className="m-shell__main">
        {tab === 'sell' && <SalesScreen settings={settings} canSell={license.canSell} />}
        {tab === 'orders' && <OrdersScreen settings={settings} />}
        {tab === 'report' && <ReportScreen isOwner={isOwner} />}
        {tab === 'more' && <HomeScreen license={license} onChange={onLicense} settings={settings} onSettings={setSettings} />}
      </main>
      <nav className="m-tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? 'm-tabs__item m-tabs__item--on' : 'm-tabs__item'} onClick={() => setTab(t.id)}>
            <t.icon size={22} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
