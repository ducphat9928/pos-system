import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, formatVnd, Stack, Stat, useToast } from '@pos/ui';
import type { LicenseState, SalesSummary, ShopSettings, SyncStatus } from '@shared/ipc';
import type { PosUser } from '../rpc';
import { pos as api } from '../api';
import { ShopSettingsCard } from './ShopSettingsCard';
import { IosInstallHint } from '../components/IosInstallHint';
import { LicenseNotice } from '../components/LicenseNotice';
import { ZaloLinkCard } from './ZaloLinkCard';
import { PrinterCard } from './PrinterCard';
import { VoiceCard } from './VoiceCard';
import { isNative } from '../native';

type Active = Extract<LicenseState, { status: 'active' }>;

function startOfToday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

const timeAgo = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'chưa');

/** Tab "Thêm": cửa hàng, người dùng, đồng bộ, doanh thu hôm nay, thông tin in bill / tài khoản ngân hàng, đăng xuất. */
export function HomeScreen({
  license,
  onChange,
  settings,
  onSettings,
}: {
  license: Active;
  onChange: (s: LicenseState) => void;
  settings: ShopSettings;
  onSettings: (s: ShopSettings) => void;
}) {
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
        {!c.features.cloudSync && <Alert tone="warning">Gói hiện tại chưa có đồng bộ đám mây — app điện thoại không lấy được sản phẩm từ máy tính tiền. Nâng gói ở Cổng chủ shop.</Alert>}

        <Card title="Hôm nay">
          <div className="m-stats">
            <Stat label="Doanh thu" value={today ? formatVnd(today.revenue) : '…'} />
            <Stat label="Số đơn" value={today ? today.orderCount : '…'} />
            <Stat label="Sản phẩm" value={products ?? '…'} />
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
            </Stack>
          )}
        </Card>

        {user && <ZaloLinkCard serverUrl={license.serverUrl} />}

        <VoiceCard />

        {isNative && <PrinterCard settings={settings} />}

        <ShopSettingsCard settings={settings} onSaved={onSettings} />

        <p className="m-muted m-small">
          {c.plan ? `Gói ${c.plan.name}` : 'Chưa có gói'}
          {license.daysLeft !== null ? ` · còn ${license.daysLeft} ngày` : ''}
        </p>
      </Stack>
    </div>
  );
}
