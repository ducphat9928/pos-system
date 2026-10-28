import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CalendarDays, ChevronRight, CloudDownload, LogOut, RefreshCw, Tags, Ticket, Users, Wallet } from 'lucide-react';
import type { PlanFeatures } from '@pos/shared-types';
import { Alert, Badge, Button, Card, formatVnd, Stack, Stat, useToast } from '@pos/ui';
import type { LicenseState, SalesSummary, ShopSettings, SyncStatus } from '@shared/ipc';
import type { PosUser } from '../rpc';
import { pos as api } from '../api';
import { ShopSettingsCard } from './ShopSettingsCard';
import { SupportCard } from '../../../desktop/src/renderer/src/features/settings/SupportCard';
import { RELOAD_CONFIRM } from '../../../desktop/src/renderer/src/features/settings/SyncCard';
import '../../../desktop/src/renderer/src/features/settings/settings.css';
import { IosInstallHint } from '../components/IosInstallHint';
import { AndroidApkHint } from '../components/AndroidApkHint';
import { LicenseNotice } from '../components/LicenseNotice';
import { ZaloLinkCard } from './ZaloLinkCard';
import { PrinterCard } from './PrinterCard';
import { VoiceCard } from './VoiceCard';
import { BankNotifyCard } from './BankNotifyCard';
import { isNative } from '../native';
import { useShopType } from '../../../desktop/src/renderer/src/hooks/useLicense';

type Active = Extract<LicenseState, { status: 'active' }>;

function startOfToday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export type ManagePage = 'catalog' | 'customers' | 'cashbook' | 'vouchers' | 'reservations' | 'attendance';

/** Trang quản lý dùng lại của desktop. `owner`: thu ngân không thấy (giống menu desktop); `feature`: chỉ gói có tính năng đó. */
const MANAGE: { id: ManagePage; label: string; hint: string; icon: typeof Users; owner?: boolean; feature?: keyof PlanFeatures }[] = [
  { id: 'attendance', label: 'Chấm công', hint: 'Nhân viên vào / ra ca bằng PIN', icon: CalendarClock, feature: 'payroll' },
  { id: 'reservations', label: 'Đặt chỗ', hint: 'Lịch hẹn, cọc, khách tới', icon: CalendarDays, feature: 'reservations' },
  { id: 'customers', label: 'Khách hàng', hint: 'Thành viên, tích điểm', icon: Users },
  { id: 'cashbook', label: 'Thu chi', hint: 'Phiếu thu, phiếu chi, sổ quỹ', icon: Wallet },
  { id: 'catalog', label: 'Danh mục & tuỳ chọn', hint: 'Đổi tên, sắp xếp, xoá danh mục', icon: Tags, owner: true },
  { id: 'vouchers', label: 'Voucher', hint: 'Phát hành, theo dõi mã giảm giá', icon: Ticket, owner: true },
];

const timeAgo = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'chưa');

/** Tab "Thêm": cửa hàng, người dùng, đồng bộ, doanh thu hôm nay, thông tin in bill / tài khoản ngân hàng, đăng xuất. */
export function HomeScreen({
  license,
  onChange,
  settings,
  onSettings,
  isOwner,
  onManage,
}: {
  license: Active;
  onChange: (s: LicenseState) => void;
  settings: ShopSettings;
  onSettings: (s: ShopSettings) => void;
  isOwner: boolean;
  onManage: (p: ManagePage) => void;
}) {
  const shopType = useShopType();
  // Gợi ý mục Danh mục theo loại hình: size / topping chỉ hợp quán đồ uống
  const catalogHint =
    shopType.itemLabel === 'món'
      ? 'Đổi tên, sắp xếp, xoá danh mục; size, topping'
      : shopType.itemLabel === 'dịch vụ'
        ? 'Đổi tên, sắp xếp, xoá danh mục; tuỳ chọn dịch vụ'
        : 'Đổi tên, sắp xếp, xoá danh mục; phân loại size, màu';
  const toast = useToast();
  const [user, setUser] = useState<PosUser | null>(null);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [today, setToday] = useState<SalesSummary | null>(null);
  const [products, setProducts] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [u, s, t, p] = await Promise.all([
      api.license.user(),
      api.sync.status(),
      api.orders.summary(startOfToday(), new Date().toISOString()),
      api.products.list(),
    ]);
    setUser(u);
    setSync(s);
    setToday(t);
    setProducts(p.length);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5_000);
    return () => clearInterval(t);
  }, [load]);

  async function syncNow() {
    try {
      setSync(await api.sync.now());
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  // Máy lẫn dữ liệu cửa hàng khác → bỏ dữ liệu trên máy, kéo lại từ máy chủ (worker tự chặn khi còn dữ liệu chưa đồng bộ)
  async function reloadData() {
    if (!confirm(RELOAD_CONFIRM)) return;
    try {
      await api.sync.reloadFromServer();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function logout() {
    if (sync && sync.pending > 0 && !confirm(`Còn ${sync.pending} thay đổi chưa đồng bộ — vẫn giữ trên máy và gửi sau khi đăng nhập lại. Đăng xuất?`)) return;
    onChange(await api.license.logout());
  }

  const c = license.claims;
  return (
    <div className="m-page">
      <header className="m-header">
        <div>
          <div className="m-title">{c.tenant.name}</div>
          <div className="m-muted">
            {user ? `${user.name} · ${user.role === 'owner' ? (c.limits.maxStaff === 0 ? 'Chủ shop · toàn quyền' : 'Chủ shop') : 'Thu ngân'}` : 'Máy kích hoạt bằng mã'}
            {c.terminalNo ? ` · Máy ${c.terminalNo}` : ''}
          </div>
        </div>
        <Button variant="ghost" icon={LogOut} onClick={() => void logout()} aria-label="Đăng xuất" />
      </header>

      <Stack gap={12}>
        <LicenseNotice license={license} onChange={onChange} />
        <IosInstallHint />
        <AndroidApkHint serverUrl={license.serverUrl} />
        {!c.features.cloudSync && <Alert tone="warning">Gói hiện tại chưa có đồng bộ đám mây — app điện thoại không lấy được sản phẩm từ máy tính tiền. Nâng gói ở Cổng chủ shop.</Alert>}

        <Card title="Hôm nay">
          <div className="m-stats">
            <Stat label="Doanh thu" value={today ? formatVnd(today.revenue) : '…'} />
            <Stat label="Số đơn" value={today ? today.orderCount : '…'} />
            <Stat label={shopType.catalogLabel} value={products ?? '…'} />
          </div>
        </Card>

        <Card title="Quản lý" flush>
          <div className="m-menu">
            {MANAGE.filter((m) => (!m.owner || isOwner) && (!m.feature || c.features[m.feature])).map((m) => (
              <button key={m.id} type="button" className="m-menu__row" onClick={() => onManage(m.id)}>
                <span className="m-menu__icon">
                  <m.icon size={20} />
                </span>
                <span className="m-menu__text">
                  <b>{m.label}</b>
                  <span className="m-muted m-small">{m.id === 'catalog' ? catalogHint : m.hint}</span>
                </span>
                <ChevronRight size={18} className="m-muted" />
              </button>
            ))}
          </div>
        </Card>

        <Card
          title="Đồng bộ"
          actions={
            <Button size="sm" variant="secondary" icon={RefreshCw} loading={sync?.running} onClick={() => void syncNow()}>
              Đồng bộ ngay
            </Button>
          }
        >
          {sync && (
            <Stack gap={6}>
              <div>
                Lần cuối: <b>{timeAgo(sync.lastSyncAt)}</b>{' '}
                {sync.pending > 0 ? <Badge tone="warning">{sync.pending} chờ gửi</Badge> : <Badge tone="success">Đã gửi hết</Badge>}
              </div>
              {sync.blocked && <Alert tone="warning">{sync.blocked}</Alert>}
              {sync.lastError && <div className="m-muted">Chưa kết nối được: {sync.lastError}. Vẫn bán bình thường, có mạng sẽ tự gửi.</div>}
              {sync.enabled && sync.lastSyncAt && sync.pending === 0 && (
                <Button size="sm" variant="ghost" icon={CloudDownload} onClick={() => void reloadData()}>
                  Tải lại dữ liệu từ máy chủ
                </Button>
              )}
            </Stack>
          )}
        </Card>

        {user && <ZaloLinkCard serverUrl={license.serverUrl} />}

        <VoiceCard />

        <BankNotifyCard />

        {isNative && <PrinterCard settings={settings} />}

        <ShopSettingsCard settings={settings} onSaved={onSettings} />

        <SupportCard />

        <p className="m-muted m-small">
          {c.plan ? `Gói ${c.plan.name}` : 'Chưa có gói'}
          {license.daysLeft !== null ? ` · còn ${license.daysLeft} ngày` : ''}
        </p>
      </Stack>
    </div>
  );
}
