import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Menu, Package, ReceiptText, ShoppingCart } from 'lucide-react';
import { Alert, Button, useToast } from '@pos/ui';
import type { LicenseState, ShopSettings } from '@shared/ipc';
import { pos, posEvents, workerReady } from './api';
import type { PosUser } from './rpc';
import { LicenseProvider } from '../../desktop/src/renderer/src/hooks/useLicense';
import { ShopSettingsProvider } from '../../desktop/src/renderer/src/hooks/useShopSettings';
import { CashbookPage } from '../../desktop/src/renderer/src/features/cashbook/CashbookPage';
import { CustomersPage } from '../../desktop/src/renderer/src/features/customers/CustomersPage';
import { CatalogSetupModal } from '../../desktop/src/renderer/src/features/products/CatalogSetupModal';
import { VouchersPage } from '../../desktop/src/renderer/src/features/vouchers/VouchersPage';
import { SubPage } from './components/SubPage';
import { HomeScreen, type ManagePage } from './screens/HomeScreen';
import { LoginScreen } from './screens/LoginScreen';
import { OrdersScreen } from './screens/OrdersScreen';
import { ProductsScreen } from './screens/ProductsScreen';
import { ReportScreen } from './screens/ReportScreen';
import { SalesScreen } from './screens/SalesScreen';
import { ApkUpdateGate } from './components/ApkUpdate';
import { rememberedServer, takeZaloParams } from './zalo';
import { useBankVoice } from './voice';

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

type Tab = 'sell' | 'orders' | 'products' | 'report' | 'more';

/** `owner`: chỉ chủ shop thấy (thu ngân không sửa sản phẩm / giá). */
const TABS: { id: Tab; label: string; icon: typeof ShoppingCart; owner?: boolean }[] = [
  { id: 'sell', label: 'Bán hàng', icon: ShoppingCart },
  { id: 'orders', label: 'Đơn hàng', icon: ReceiptText },
  { id: 'products', label: 'Sản phẩm', icon: Package, owner: true },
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
  return (
    <ApkUpdateGate serverUrl={license.serverUrl}>
      {license.status !== 'active' ? (
        <LoginScreen license={license} onDone={setLicense} initialError={zaloError} />
      ) : (
        // Form sản phẩm / trang quản lý của desktop đọc tính năng gói (LicenseProvider) và thông tin cửa hàng (ShopSettingsProvider)
        <LicenseProvider>
          <ShopSettingsProvider>
            <Shell license={license} onLicense={setLicense} />
          </ShopSettingsProvider>
        </LicenseProvider>
      )}
    </ApkUpdateGate>
  );
}

function Shell({ license, onLicense }: { license: Extract<LicenseState, { status: 'active' }>; onLicense: (s: LicenseState) => void }) {
  const [tab, setTab] = useState<Tab>('sell');
  const [manage, setManage] = useState<ManagePage | null>(null);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [user, setUser] = useState<PosUser | null>(null);
  useBankVoice();

  useEffect(() => {
    void pos.license.user().then(setUser);
    // Thông tin cửa hàng dùng chung giữa các máy: máy khác sửa → đồng bộ kéo về → đọc lại định kỳ
    const load = () =>
      void pos.settings.get().then((s) => {
        // Máy mới: tên in trên bill lấy tạm tên cửa hàng đăng ký
        const next = s.shopName ? s : { ...s, shopName: license.claims.tenant.name };
        setSettings((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
      });
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [license.claims.tenant.name]);

  if (!settings) return <div className="m-center m-muted">Đang tải…</div>;
  // Máy kích hoạt bằng mã (không có người đăng nhập) coi như chủ shop
  const isOwner = !user || user.role === 'owner';

  return (
    <div className="m-shell">
      <main className="m-shell__main">
        {tab === 'sell' && <SalesScreen settings={settings} license={license} onLicense={onLicense} />}
        {tab === 'orders' && <OrdersScreen settings={settings} />}
        {tab === 'products' && isOwner && <ProductsScreen />}
        {tab === 'report' && <ReportScreen isOwner={isOwner} />}
        {tab === 'more' && <HomeScreen license={license} onChange={onLicense} settings={settings} onSettings={setSettings} isOwner={isOwner} onManage={setManage} />}
      </main>
      {manage === 'catalog' && <CatalogSetupModal onClose={() => setManage(null)} onChanged={() => undefined} />}
      {manage === 'customers' && (
        <SubPage title="Khách hàng" onClose={() => setManage(null)}>
          <CustomersPage active />
        </SubPage>
      )}
      {manage === 'cashbook' && (
        <SubPage title="Thu chi" onClose={() => setManage(null)}>
          <CashbookPage />
        </SubPage>
      )}
      {manage === 'vouchers' && (
        <SubPage title="Voucher" onClose={() => setManage(null)}>
          <VouchersPage active />
        </SubPage>
      )}
      <nav className="m-tabs">
        {TABS.filter((t) => !t.owner || isOwner).map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? 'm-tabs__item m-tabs__item--on' : 'm-tabs__item'} onClick={() => setTab(t.id)}>
            <t.icon size={22} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
