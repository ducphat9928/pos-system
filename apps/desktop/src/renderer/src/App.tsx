import { useCallback, useEffect, useRef, useState } from 'react';
import { Armchair, BarChart3, CalendarClock, MonitorSmartphone, Package, ReceiptText, Settings, ShoppingCart, Wallet } from 'lucide-react';
import type { OrderStatus } from '@pos/shared-types';
import { CashbookPage } from './features/cashbook/CashbookPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { ProductsPage } from './features/products/ProductsPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SalesPage } from './features/sales/SalesPage';
import { TablesPage } from './features/tables/TablesPage';
import { QrDock } from './features/qr/QrDock';
import { BankAlerts } from './features/bank-alerts/BankAlerts';
import { ExpiryBanner } from './features/license/ExpiryBanner';
import { UpdateBanner } from './features/updates/UpdateBanner';
import { SettingsPage } from './features/settings/SettingsPage';
import { DevicesPage } from './features/devices/DevicesPage';
import { AttendancePage } from './features/attendance/AttendancePage';
import { useHotkeys } from '@pos/ui';
import { useFeature, useShopType } from './hooks/useLicense';
import { useShopSettings } from './hooks/useShopSettings';
import { AppShell, type NavItem } from './layout/AppShell';

type Page = 'sales' | 'tables' | 'orders' | 'products' | 'cashbook' | 'reports' | 'attendance' | 'devices' | 'settings';

const PENDING_POLL_MS = 30_000;

export function App() {
  const [page, setPage] = useState<Page>('sales');
  // Bộ lọc mở sẵn khi vào trang Đơn hàng; đổi key để trang mount lại với bộ lọc mới.
  const [ordersView, setOrdersView] = useState<{ key: number; status: OrderStatus | '' }>({ key: 0, status: '' });
  const [pendingCount, setPendingCount] = useState(0);
  const { settings } = useShopSettings();
  const tableMap = useFeature('tableMap');
  const qrOrder = useFeature('qrOrder');
  const payroll = useFeature('payroll');
  const shop = useShopType();

  // Quán cafe / quán ăn / nail (gói có sơ đồ bàn): mở app là vào thẳng sơ đồ bàn — chỉ lần đầu, không giành lại khi đang dùng
  const startPicked = useRef(false);
  useEffect(() => {
    if (startPicked.current || !tableMap) return;
    startPicked.current = true;
    if (shop.startPage === 'tables') setPage((p) => (p === 'sales' ? 'tables' : p));
  }, [tableMap, shop.startPage]);

  const refreshPending = useCallback(() => void window.pos.orders.countPending().then(setPendingCount), []);

  useEffect(() => {
    refreshPending();
    const t = setInterval(refreshPending, PENDING_POLL_MS);
    return () => clearInterval(t);
  }, [refreshPending]);

  useEffect(refreshPending, [page, refreshPending]);

  const openOrders = (status: OrderStatus | '' = '') => {
    setOrdersView((v) => ({ key: v.key + 1, status }));
    setPage('orders');
  };

  const nav: NavItem<Page>[] = [
    { id: 'sales', label: 'Bán hàng', icon: ShoppingCart, shortcut: 'Alt+1' },
    // Gói F&B / Spa: sơ đồ bàn (Alt+7 để không đổi phím tắt quen thuộc của các trang khác)
    ...(tableMap ? [{ id: 'tables' as const, label: shop.seatLabel, icon: Armchair, shortcut: 'Alt+7' }] : []),
    { id: 'orders', label: 'Đơn hàng', icon: ReceiptText, shortcut: 'Alt+2', badge: pendingCount },
    { id: 'products', label: 'Sản phẩm', icon: Package, shortcut: 'Alt+3' },
    { id: 'cashbook', label: 'Thu chi', icon: Wallet, shortcut: 'Alt+4' },
    { id: 'reports', label: 'Báo cáo', icon: BarChart3, shortcut: 'Alt+5' },
    // Gói Pro (shop vừa / lớn): nhân viên chấm công bằng PIN
    ...(payroll ? [{ id: 'attendance' as const, label: 'Chấm công', icon: CalendarClock, shortcut: 'Alt+9' }] : []),
    { id: 'devices', label: 'Thiết bị quầy', icon: MonitorSmartphone, shortcut: 'Alt+8' },
    { id: 'settings', label: 'Cài đặt', icon: Settings, shortcut: 'Alt+6' },
  ];

  const navigate = (id: Page) => (id === 'orders' ? openOrders() : setPage(id));

  useHotkeys(Object.fromEntries(nav.map((n) => [n.shortcut!, () => navigate(n.id)])));

  return (
    <AppShell nav={nav} active={page} onNavigate={navigate} shopName={settings?.shopName} banner={
        <>
          <ExpiryBanner />
          <UpdateBanner />
        </>
      }
    >
      {/* Bán hàng luôn mounted để giữ giỏ hàng khi chuyển sang trang khác. */}
      <div hidden={page !== 'sales'} style={{ height: '100%' }}>
        <SalesPage
          active={page === 'sales'}
          pendingCount={pendingCount}
          onOrdersChanged={refreshPending}
          onOpenPendingOrders={() => openOrders('pending_payment')}
          onOpenSettings={() => setPage('settings')}
        />
      </div>
      {tableMap && (
        <div hidden={page !== 'tables'} style={{ height: '100%' }}>
          <TablesPage active={page === 'tables'} onOrdersChanged={refreshPending} onOpenSettings={() => setPage('settings')} />
        </div>
      )}
      {page === 'orders' && (
        <OrdersPage key={ordersView.key} initialStatus={ordersView.status} onOrdersChanged={refreshPending} />
      )}
      {page === 'products' && <ProductsPage />}
      {page === 'cashbook' && <CashbookPage />}
      {page === 'reports' && <ReportsPage />}
      {page === 'attendance' && payroll && <AttendancePage active />}
      {page === 'devices' && <DevicesPage />}
      {page === 'settings' && <SettingsPage />}
      <BankAlerts onOrdersChanged={refreshPending} />
      {tableMap && qrOrder && <QrDock onOrdersChanged={refreshPending} />}
    </AppShell>
  );
}
