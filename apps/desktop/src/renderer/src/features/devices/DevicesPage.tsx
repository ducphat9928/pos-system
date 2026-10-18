import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Banknote, MonitorSmartphone, Pencil, Plus, QrCode, RefreshCw, Trash2, Tv } from 'lucide-react';
import type { CounterDeviceSettings, DisplayDevice, PrinterInfo, ScreenInfo } from '@shared/ipc';
import { Alert, Badge, Button, Card, Checkbox, Field, FormGrid, Input, PageHeader, Select, Stack, useToast } from '@pos/ui';
import { useFeature, useShopType } from '../../hooks/useLicense';
import { useShopSettings } from '../../hooks/useShopSettings';
import { formatDateTime } from '../../lib/format';
import { SpeakerSettingsCard } from '../bank-alerts/SpeakerSettingsCard';
import { LabelSettingsCard } from '../printing/LabelSettingsCard';
import { CupLabelCard } from '../printing/CupLabelCard';
import { PrinterSettingsCard } from '../printing/PrinterSettingsCard';
import { KitchenPrinterCard } from '../tables/KitchenPrinterCard';
import './devices.css';

/**
 * Thiết bị quầy — quản lý & cấu hình từng thiết bị gắn với máy bán hàng này:
 * máy in hoá đơn, máy in bếp, máy in tem, két tiền, loa đọc tiền, màn hình khách (màn hình thứ 2),
 * hộp QR / máy tính bảng đã ghép. Cài đặt lưu theo từng máy POS.
 */
export function DevicesPage() {
  const { settings: shop } = useShopSettings();
  const kitchenPrint = useFeature('kitchenPrint');
  const shopType = useShopType();
  // Kết nối ngân hàng là dịch vụ thêm — shop chưa có thì ẩn hẳn thẻ loa, không nhắc nâng gói
  const bankWebhook = useFeature('bankWebhook');
  const tts = useFeature('tts');
  const [s, setS] = useState<CounterDeviceSettings | null>(null);

  useEffect(() => {
    void window.pos.devices.getSettings().then(setS);
  }, []);

  return (
    <div className="page">
      <PageHeader title="Thiết bị quầy" subtitle="Máy in, két tiền, loa, màn hình khách và hộp QR của máy bán hàng này" />
      <Stack gap={20}>
        {shop && <PrinterSettingsCard shop={shop} />}
        {s && <CashDrawerCard settings={s} onChange={setS} />}
        {(bankWebhook || tts) && <SpeakerSettingsCard />}
        {s && <CustomerScreenCard settings={s} onChange={setS} />}
        <QrBoxesCard />
        {kitchenPrint && <KitchenPrinterCard />}
        {/* Tem ly chỉ cho quán đồ uống; máy in tem cần cho tem ly hoặc tem mã vạch (bán lẻ) */}
        {shopType.cupLabels && <CupLabelCard />}
        {(shopType.barcode || shopType.cupLabels) && <LabelSettingsCard barcode={shopType.barcode} />}
      </Stack>
    </div>
  );
}

function useSave(onChange: (s: CounterDeviceSettings) => void) {
  const toast = useToast();
  return async (next: CounterDeviceSettings) => {
    try {
      onChange(await window.pos.devices.updateSettings(next));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
}

function CashDrawerCard({ settings, onChange }: { settings: CounterDeviceSettings; onChange: (s: CounterDeviceSettings) => void }) {
  const toast = useToast();
  const save = useSave(onChange);
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [opening, setOpening] = useState(false);
  const d = settings.cashDrawer;

  useEffect(() => {
    void window.pos.printer.list().then(setPrinters).catch(() => undefined);
  }, []);

  async function test() {
    setOpening(true);
    try {
      await window.pos.devices.openDrawer();
      toast.success('Đã gửi lệnh mở két');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOpening(false);
    }
  }

  return (
    <Card
      title={
        <span className="row">
          <Banknote size={18} /> Ngăn kéo đựng tiền
        </span>
      }
      description="Két cắm vào cổng két (RJ11) phía sau máy in hoá đơn — máy in gửi lệnh mở két."
      actions={
        <Button size="sm" variant="secondary" loading={opening} onClick={() => void test()}>
          Mở két thử
        </Button>
      }
    >
      <FormGrid>
        <Field label="Máy in nối két">
          <Select value={d.printerName} onChange={(e) => void save({ ...settings, cashDrawer: { ...d, printerName: e.target.value } })}>
            <option value="">Dùng máy in hoá đơn</option>
            {printers.map((p) => (
              <option key={p.name} value={p.name}>
                {p.displayName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tự động">
          <Checkbox
            checked={d.autoOpen}
            onChange={(v) => void save({ ...settings, cashDrawer: { ...d, autoOpen: v } })}
            label="Tự mở két khi thu tiền mặt xong"
          />
        </Field>
      </FormGrid>
    </Card>
  );
}

function CustomerScreenCard({ settings, onChange }: { settings: CounterDeviceSettings; onChange: (s: CounterDeviceSettings) => void }) {
  const save = useSave(onChange);
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  const c = settings.customerScreen;

  useEffect(() => {
    void window.pos.devices.screens().then(setScreens);
  }, []);

  const second = screens.filter((x) => !x.primary);
  return (
    <Card
      title={
        <span className="row">
          <Tv size={18} /> Màn hình khách (màn hình thứ 2)
        </span>
      }
      description="Máy POS 2 màn hình: màn phía khách hiện món đang mua, tổng tiền, mã QR chuyển khoản và lời cảm ơn."
      actions={
        <Button size="sm" variant="secondary" onClick={() => void window.pos.devices.openScreen()}>
          {second.length ? 'Mở màn hình khách' : 'Xem thử'}
        </Button>
      }
    >
      <Stack gap={12}>
        {screens.length > 0 && second.length === 0 && (
          <Alert tone="info">Máy đang có 1 màn hình. Cắm màn hình thứ 2 (hoặc máy POS 2 màn hình) rồi mở lại trang này; “Xem thử” mở trong cửa sổ.</Alert>
        )}
        <FormGrid>
          <Field label="Hiển thị trên">
            <Select
              value={c.displayId === null ? '' : String(c.displayId)}
              onChange={(e) => void save({ ...settings, customerScreen: { ...c, displayId: e.target.value ? Number(e.target.value) : null } })}
            >
              <option value="">Tự chọn màn hình phụ</option>
              {screens.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                  {x.primary ? ' — màn hình chính' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tự động">
            <Checkbox
              checked={c.enabled}
              onChange={(v) => void save({ ...settings, customerScreen: { ...c, enabled: v } })}
              label="Bật màn hình khách khi mở app"
            />
          </Field>
        </FormGrid>
      </Stack>
    </Card>
  );
}

function QrBoxesCard() {
  const toast = useToast();
  const [list, setList] = useState<DisplayDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string; url: string; qr: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; error?: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await window.pos.devices.list());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    // Đang chờ ghép → làm mới nhanh để thấy thiết bị vừa ghép xong
    const t = setInterval(() => void load(), pairing ? 3_000 : 15_000);
    return () => clearInterval(t);
  }, [load, pairing]);

  async function pair() {
    setBusy(true);
    try {
      const p = await window.pos.devices.pair();
      setPairing({ ...p, qr: await QRCode.toDataURL(p.url, { margin: 1, width: 220 }) });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (!editing) return;
    if (!editing.name.trim()) return setEditing({ ...editing, error: 'Nhập tên thiết bị' });
    try {
      await window.pos.devices.rename(editing.id, editing.name);
      setEditing(null);
      void load();
    } catch (err) {
      setEditing({ ...editing, error: (err as Error).message });
    }
  }

  async function remove(d: DisplayDevice) {
    if (!confirm(`Gỡ “${d.name}”? Thiết bị sẽ ngắt ngay, muốn dùng lại phải ghép lại.`)) return;
    try {
      await window.pos.devices.remove(d.id);
      void load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  // Thiết bị vừa ghép xong → đóng khung mã ghép
  const newest = list?.[list.length - 1];
  useEffect(() => {
    if (pairing && newest && Date.parse(newest.createdAt) > Date.parse(pairing.expiresAt) - 10 * 60_000) {
      toast.success(`Đã ghép ${newest.name}`);
      setPairing(null);
    }
  }, [newest, pairing, toast]);

  return (
    <Card
      title={
        <span className="row">
          <MonitorSmartphone size={18} /> Hộp QR / máy tính bảng
        </span>
      }
      description="Dùng máy tính bảng hoặc điện thoại cũ đặt trên quầy làm hộp QR: hiện món, mã QR đúng số tiền và đọc “Đã nhận … đồng”. Cần Internet."
      actions={
        <span className="row">
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>
            Làm mới
          </Button>
          <Button size="sm" icon={Plus} loading={busy} onClick={() => void pair()}>
            Thêm thiết bị
          </Button>
        </span>
      }
    >
      <Stack gap={12}>
        {error && <Alert tone="warning">{error}</Alert>}
        {pairing && (
          <div className="pair-box">
            <img src={pairing.qr} alt="" width={180} height={180} />
            <div>
              <div className="pair-box__step">
                1. Trên máy tính bảng / điện thoại, quét mã QR bên cạnh — hoặc mở <b className="mono">{pairing.url.split('?')[0]}</b>
              </div>
              <div className="pair-box__step">2. Nhập mã ghép (quét QR thì tự điền):</div>
              <div className="pair-box__code">{pairing.code.replace(/(\d{3})(\d{3})/, '$1 $2')}</div>
              <div className="muted">Mã dùng một lần, hết hạn lúc {formatDateTime(pairing.expiresAt)}. Ghép xong khung này tự đóng.</div>
              <Button size="sm" variant="ghost" onClick={() => setPairing(null)}>
                Đóng
              </Button>
            </div>
          </div>
        )}
        {list && list.length === 0 && !pairing && (
          <div className="muted row">
            <QrCode size={18} /> Chưa ghép thiết bị nào.
          </div>
        )}
        {list && list.length > 0 && (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Thiết bị</th>
                <th>Trạng thái</th>
                <th>Lần cuối kết nối</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td>
                    {editing?.id === d.id ? (
                      <span className="row" style={{ alignItems: 'flex-start' }}>
                        <Field error={editing.error}>
                          <Input
                            size="sm"
                            value={editing.name}
                            autoFocus
                            onChange={(e) => setEditing({ id: d.id, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void rename();
                              if (e.key === 'Escape') setEditing(null);
                            }}
                          />
                        </Field>
                        <Button size="sm" onClick={() => void rename()}>
                          Lưu
                        </Button>
                      </span>
                    ) : (
                      <span className="row">
                        <b>{d.name}</b>
                        <Button size="sm" variant="ghost" icon={Pencil} aria-label="Đổi tên" onClick={() => setEditing({ id: d.id, name: d.name })} />
                      </span>
                    )}
                    {d.userAgent && <div className="muted device-ua">{deviceLabel(d.userAgent)}</div>}
                  </td>
                  <td>{d.online ? <Badge tone="success">Đang kết nối</Badge> : <Badge>Ngoại tuyến</Badge>}</td>
                  <td className="muted">{d.lastSeenAt ? formatDateTime(d.lastSeenAt) : 'Chưa kết nối'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={() => void remove(d)}>
                      Gỡ
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Stack>
    </Card>
  );
}

/** "Mozilla/5.0 (Linux; Android 13; SM-T225)…" → "Android 13 · SM-T225" */
function deviceLabel(ua: string): string {
  const android = /Android ([\d.]+); ([^;)]+)/.exec(ua);
  if (android) return `Android ${android[1]} · ${android[2]!.trim()}`;
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Windows/.test(ua)) return 'Máy tính Windows';
  return 'Trình duyệt';
}
