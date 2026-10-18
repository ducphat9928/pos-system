import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Armchair,
  BarChart3,
  CalendarClock,
  CalendarDays,
  LogOut,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Ticket,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import type { OrderStatus } from '@pos/shared-types';
import { CashbookPage } from './features/cashbook/CashbookPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { VouchersPage } from './features/vouchers/VouchersPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { ProductsPage } from './features/products/ProductsPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SalesPage } from './features/sales/SalesPage';
import { TablesPage } from './features/tables/TablesPage';
import { ReservationsPage } from './features/reservations/ReservationsPage';
import { QrDock } from './features/qr/QrDock';
import { BankAlerts } from './features/bank-alerts/BankAlerts';
import { ExpiryBanner } from './features/license/ExpiryBanner';
import { UpdateBanner } from './features/updates/UpdateBanner';
import { SettingsPage, type SettingsSection } from './features/settings/SettingsPage';
import { AttendancePage } from './features/attendance/AttendancePage';
import { useHotkeys } from '@pos/ui';
import { useFeature, useIsOwner, useLicense, useShopType } from './hooks/useLicense';
import { useShopSettings } from './hooks/useShopSettings';
import { AppShell, type NavItem } from './layout/AppShell';

type Page = 'sales' | 'tables' | 'reservations' | 'orders' | 'customers' | 'vouchers' | 'products' | 'cashbook' | 'reports' | 'attendance' | 'settings';

const PENDING_POLL_MS = 30_000;

export function App() {
  const [page, setPage] = useState<Page>('sales');
  // Bộ lọc mở sẵn khi vào trang Đơn hàng; đổi key để trang mount lại với bộ lọc mới.
  const [ordersView, setOrdersView] = useState<{ key: number; status: OrderStatus | '' }>({ key: 0, status: '' });
  const [pendingCount, setPendingCount] = useState(0);
  // Trang Cài đặt: null = danh sách mục, còn lại = đang mở chi tiết một mục
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const { settings } = useShopSettings();
  const tableMap = useFeature('tableMap');
  const qrOrder = useFeature('qrOrder');
  const payroll = useFeature('payroll');
  const reservations = useFeature('reservations');
  // Khách đặt chỗ tới → mở thẳng bàn đó ở sơ đồ bàn (đổi key để mở lại cùng bàn)
  const [tableFocus, setTableFocus] = useState<{ key: number; tableId: string } | null>(null);
  const shop = useShopType();
  const isOwner = useIsOwner();

  // Quán cafe / quán ăn / nail (gói có sơ đồ bàn): mở app là vào thẳng sơ đồ bàn — chỉ lần đầu, không giành lại khi đang dùng
  const startPicked = useRef(false);
  useEffect(() => {
    if (startPicked.current || !tableMap) return;
    startPicked.current = true;
    if (shop.startPage === 'tables') setPage((p) => (p === 'sales' ? 'tables' : p));
  }, [tableMap, shop.startPage]);

  const refreshPending = useCallback(() => void window.pos.orders.countPending().then(setPendingCount), []);
  // Cảnh báo trên mục Sản phẩm (chỉ chủ shop thấy mục này): số sản phẩm hết / sắp hết + số lô đã / sắp hết hạn dùng
  const [lowStockCount, setLowStockCount] = useState(0);
  const refreshLowStock = useCallback(() => {
    if (!isOwner) return;
    void Promise.all([window.pos.stock.lowStock(), window.pos.stock.expiringBatches()]).then(([low, exp]) =>
      setLowStockCount(new Set([...low.map((p) => p.productId), ...exp.map((b) => b.productId)]).size),
    );
  }, [isOwner]);

  useEffect(() => {
    const tick = () => {
      refreshPending();
      refreshLowStock();
    };
    tick();
    const t = setInterval(tick, PENDING_POLL_MS);
    return () => clearInterval(t);
  }, [refreshPending, refreshLowStock]);

  useEffect(refreshPending, [page, refreshPending]);
  useEffect(refreshLowStock, [page, refreshLowStock]);

  const openOrders = (status: OrderStatus | '' = '') => {
    setOrdersView((v) => ({ key: v.key + 1, status }));
    setPage('orders');
  };

  const openSettings = (section: SettingsSection | null) => {
    setSettingsSection(section);
    setPage('settings');
  };

  const allNav: NavItem<Page>[] = [
    { id: 'sales', label: 'Bán hàng', icon: ShoppingCart, shortcut: 'Alt+1' },
    // Gói F&B / Spa: sơ đồ bàn (Alt+7 để không đổi phím tắt quen thuộc của các trang khác)
    ...(tableMap ? [{ id: 'tables' as const, label: shop.seatLabel, icon: Armchair, shortcut: 'Alt+7' }] : []),
    ...(reservations ? [{ id: 'reservations' as const, label: 'Đặt chỗ', icon: CalendarDays, shortcut: 'Alt+0' }] : []),
    { id: 'orders', label: 'Đơn hàng', icon: ReceiptText, shortcut: 'Alt+2', badge: pendingCount },
    // Khách hàng thân thiết: thu ngân cũng cần tra điểm, gửi thẻ cho khách
    { id: 'customers', label: 'Khách hàng', icon: Users, shortcut: 'Alt+k' },
    // Phát hành voucher: chủ shop; thu ngân chỉ nhập mã khi thanh toán
    ...(isOwner ? [{ id: 'vouchers' as const, label: 'Voucher', icon: Ticket, shortcut: 'Alt+v' }] : []),
    // Thu ngân chỉ bán hàng: không sửa sản phẩm, không xem báo cáo (lãi, giá vốn), không đổi cài đặt / thiết bị
    ...(isOwner ? [{ id: 'products' as const, label: shop.catalogLabel, icon: Package, shortcut: 'Alt+3', badge: lowStockCount }] : []),
    { id: 'cashbook', label: 'Thu chi', icon: Wallet, shortcut: 'Alt+4' },
    ...(isOwner ? [{ id: 'reports' as const, label: 'Báo cáo', icon: BarChart3, shortcut: 'Alt+5' }] : []),
    // Gói Pro (shop vừa / lớn): nhân viên chấm công bằng PIN
    ...(payroll ? [{ id: 'attendance' as const, label: 'Chấm công', icon: CalendarClock, shortcut: 'Alt+9' }] : []),
    // Thiết bị quầy nằm trong Cài đặt (Alt+8 mở thẳng mục đó)
    ...(isOwner ? [{ id: 'settings' as const, label: 'Cài đặt', icon: Settings, shortcut: 'Alt+6' }] : []),
  ];
  // Chủ shop ẩn được mục không dùng (Cài đặt → Danh mục bên trái); Bán hàng và Cài đặt luôn hiện để không tự khoá mình
  const hideableNav = allNav.filter((n) => n.id !== 'sales' && n.id !== 'settings');
  const hiddenNav = settings?.hiddenNav ?? [];
  const nav = allNav.filter((n) => !hiddenNav.includes(n.id) || !hideableNav.includes(n));

  // Đổi người đăng nhập (chủ shop → thu ngân) khi đang ở trang bị ẩn → về Bán hàng
  useEffect(() => {
    if (!nav.some((n) => n.id === page)) setPage('sales');
  });

  // Bấm mục ở thanh bên (kể cả mục đang mở) → trang Sơ đồ bàn quay về danh sách, không kẹt ở màn một bàn
  const [navKey, setNavKey] = useState(0);
  const navigate = (id: Page) => {
    setNavKey((k) => k + 1);
    if (id === 'orders') openOrders();
    else if (id === 'settings') openSettings(null);
    else setPage(id);
  };

  useHotkeys({
    ...Object.fromEntries(nav.map((n) => [n.shortcut!, () => navigate(n.id)])),
    ...(isOwner ? { 'Alt+8': () => openSettings('devices') } : {}),
  });

  return (
    <AppShell nav={nav} active={page} onNavigate={navigate} shopName={settings?.shopName} footer={<UserBox />} banner={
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
          onOpenSettings={() => openSettings('bank')}
        />
      </div>
      {tableMap && (
        <div hidden={page !== 'tables'} style={{ height: '100%' }}>
          <TablesPage active={page === 'tables'} focus={tableFocus} navKey={navKey} onOrdersChanged={refreshPending} onOpenSettings={() => openSettings('bank')} />
        </div>
      )}
      {page === 'reservations' && reservations && (
        <ReservationsPage
          active
          onOpenTable={(tableId) => {
            if (!tableMap) return;
            setTableFocus((f) => ({ key: (f?.key ?? 0) + 1, tableId }));
            setPage('tables');
          }}
        />
      )}
      {page === 'orders' && (
        <OrdersPage key={ordersView.key} initialStatus={ordersView.status} onOrdersChanged={refreshPending} />
      )}
      {page === 'customers' && <CustomersPage active />}
      {page === 'vouchers' && <VouchersPage active />}
      {page === 'products' && <ProductsPage />}
      {page === 'cashbook' && <CashbookPage />}
      {page === 'reports' && <ReportsPage />}
      {page === 'attendance' && payroll && <AttendancePage active />}
      {page === 'settings' && <SettingsPage section={settingsSection} onSection={setSettingsSection} navItems={hideableNav} />}
      <BankAlerts onOrdersChanged={refreshPending} />
      {tableMap && qrOrder && <QrDock onOrdersChanged={refreshPending} />}
    </AppShell>
  );
}

const ROLE_LABEL = { owner: 'Chủ cửa hàng', cashier: 'Thu ngân' } as const;

/** Người đăng nhập máy này + Đăng xuất; máy kích hoạt bằng mã thì không có người đăng nhập → ẩn. */
function UserBox() {
  const { user, license, logout } = useLicense();
  if (!user) return null;
  // Gói 1 tài khoản (Bán lẻ Bình dân): chủ shop kiêm thu ngân, nắm mọi quyền
  const role = user.role === 'owner' && license && 'claims' in license && license.claims.limits.maxStaff === 0 ? 'Chủ shop · toàn quyền' : ROLE_LABEL[user.role];
  const confirmLogout = () => {
    if (confirm(`Đăng xuất ${user.name} khỏi máy này? Dữ liệu bán hàng vẫn giữ trên máy.`)) void logout();
  };
  return (
    <>
      <div className="sidebar__user" title={`${user.name} · ${role}`}>
        <UserRound size={19} />
        <div style={{ minWidth: 0 }}>
          <div className="sidebar__user-name">{user.name}</div>
          <div className="sidebar__user-role">{role}</div>
        </div>
      </div>
      <button className="sidebar__item" onClick={confirmLogout} title="Đăng xuất">
        <LogOut size={19} />
        <span>Đăng xuất</span>
      </button>
    </>
  );
}
