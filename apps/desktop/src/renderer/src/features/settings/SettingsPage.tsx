import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  ChevronRight,
  DatabaseBackup,
  Landmark,
  LifeBuoy,
  MonitorSmartphone,
  PanelLeft,
  QrCode,
  Save,
  ShieldCheck,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { BANKS, findBank } from '@pos/shared-types';
import type { ShopSettings } from '@shared/ipc';
import { phoneError, sanitizeDescription, validateVietQr } from '@pos/shared-types';
import { NumberInput, PhoneInput, useFieldErrors, useHotkeys } from '@pos/ui';
import { useFeature } from '../../hooks/useLicense';
import { useShopSettings } from '../../hooks/useShopSettings';
import { Alert, Button, Card, Checkbox, Field, FormGrid, Input, PageHeader, Select, Stack, useToast, VietQrImage } from '@pos/ui';
import { LicenseCard } from '../license/LicenseCard';
import { DevicesSettings } from '../devices/DevicesSettings';
import { DataExportCard } from './DataExportCard';
import { SyncCard } from './SyncCard';
import { OpsCard } from './OpsCard';
import { SupportCard } from './SupportCard';
import { UpdateCard } from '../updates/UpdateCard';
import './settings.css';

const SAMPLE_AMOUNT = 10_000;

export type SettingsSection = 'shop' | 'bank' | 'expiry' | 'devices' | 'menu' | 'software' | 'data' | 'support';

/** Mục thanh bên chủ shop được ẩn (Bán hàng và Cài đặt luôn hiện). */
export interface HideableNav {
  id: string;
  label: string;
  icon: LucideIcon;
}

/** Các ô sửa trong form Cài đặt — trường khác (ghi chú nhanh, tích điểm, mục ẩn) lưu ở chỗ khác, lấy bản mới nhất khi lưu. */
const FORM_KEYS = [
  'shopName',
  'phone',
  'address',
  'receiptFooter',
  'wifiName',
  'wifiPassword',
  'bankBin',
  'bankAccountNo',
  'bankAccountName',
  'expiryWarnDays',
] as const satisfies readonly (keyof ShopSettings)[];

/** Mục có ô nhập dùng chung nút Lưu thay đổi (Ctrl+S). */
const FORM_SECTIONS: SettingsSection[] = ['shop', 'bank', 'expiry'];

interface Props {
  /** null = danh sách các mục; bấm một mục mới vào chi tiết. */
  section: SettingsSection | null;
  onSection: (s: SettingsSection | null) => void;
  /** Mục thanh bên có thể ẩn (theo gói / quyền của người đăng nhập). */
  navItems: HideableNav[];
}

export function SettingsPage({ section, onSection, navItems }: Props) {
  const toast = useToast();
  const { settings, save } = useShopSettings();
  const [form, setForm] = useState<ShopSettings | null>(settings);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'phone' | 'bankBin' | 'bankAccountNo' | 'expiryWarnDays'>();
  const batchAllowed = useFeature('batchExpiry');

  useEffect(() => {
    if (settings && !form) setForm(settings);
  }, [settings, form]);

  const dirty = !!form && !!settings && FORM_KEYS.some((k) => form[k] !== settings[k]);

  const submit = async () => {
    if (!form || !settings || saving || !dirty) return;
    setError(null);
    const hasBank = !!(form.bankBin || form.bankAccountNo);
    const phoneErr = phoneError(form.phone);
    const ok = fe.check({
      phone: phoneErr,
      bankBin: hasBank && !form.bankBin && 'Chọn ngân hàng nhận tiền',
      bankAccountNo: hasBank && !/^[0-9A-Za-z]{4,19}$/.test(form.bankAccountNo) && 'Số tài khoản phải gồm 4–19 chữ số/chữ cái, không dấu cách',
    });
    if (!ok) {
      // Ô báo lỗi có thể nằm ở mục khác → mở mục đó
      onSection(phoneErr ? 'shop' : 'bank');
      return;
    }
    setSaving(true);
    try {
      const next = { ...settings };
      for (const k of FORM_KEYS) (next as Record<string, unknown>)[k] = form[k];
      setForm(await save(next));
      toast.success('Đã lưu cài đặt');
    } catch (e) {
      const msg = (e as Error).message;
      // Lỗi kiểm tra từ máy → đúng ô nếu nhận ra, mở mục chứa ô đó
      if (/^Số điện thoại/.test(msg)) {
        fe.setErrors({ phone: msg });
        onSection('shop');
      } else if (/ngân hàng|Ngân hàng/.test(msg)) {
        fe.setErrors({ bankBin: msg });
        onSection('bank');
      } else if (/^Số tài khoản/.test(msg)) {
        fe.setErrors({ bankAccountNo: msg });
        onSection('bank');
      } else if (/cảnh báo hạn dùng/.test(msg)) {
        fe.setErrors({ expiryWarnDays: msg });
        onSection('expiry');
      } else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  useHotkeys({ 'Ctrl+s': () => void submit() });

  if (!form || !settings) return null;

  const set = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) => {
    setForm((f) => f && { ...f, [key]: value });
    fe.clear(key as 'phone');
  };
  const bank = findBank(form.bankBin);
  const savedBank = findBank(settings.bankBin);
  const hiddenCount = navItems.filter((n) => settings.hiddenNav.includes(n.id)).length;

  const sections: { id: SettingsSection; icon: LucideIcon; title: string; description: string; summary?: string; show?: boolean }[] = [
    {
      id: 'shop',
      icon: Store,
      title: 'Thông tin cửa hàng',
      description: 'Tên, số điện thoại, địa chỉ, wifi — in trên hoá đơn',
      summary: settings.shopName || 'Chưa đặt tên cửa hàng',
    },
    {
      id: 'bank',
      icon: Landmark,
      title: 'Tài khoản nhận chuyển khoản',
      description: 'Ngân hàng và số tài khoản để tạo mã VietQR',
      summary: savedBank && settings.bankAccountNo ? `${savedBank.shortName} · ${settings.bankAccountNo}` : 'Chưa cài tài khoản',
    },
    {
      id: 'expiry',
      icon: CalendarClock,
      title: 'Hạn sử dụng',
      description: 'Báo trước khi lô hàng hết hạn dùng',
      summary: `Cảnh báo trước ${settings.expiryWarnDays} ngày`,
      show: batchAllowed,
    },
    {
      id: 'devices',
      icon: MonitorSmartphone,
      title: 'Thiết bị quầy',
      description: 'Máy in, két tiền, loa, màn hình khách, hộp QR của máy này',
    },
    {
      id: 'menu',
      icon: PanelLeft,
      title: 'Danh mục bên trái',
      description: 'Ẩn mục cửa hàng không dùng cho thanh bên gọn hơn',
      summary: hiddenCount ? `Đang ẩn ${hiddenCount} mục` : 'Đang hiện đủ',
    },
    {
      id: 'software',
      icon: ShieldCheck,
      title: 'Phần mềm',
      description: 'Bản quyền, gia hạn gói và cập nhật app',
    },
    {
      id: 'data',
      icon: DatabaseBackup,
      title: 'Dữ liệu & sao lưu',
      description: 'Đồng bộ máy chủ, xuất Excel, sao lưu tự động',
    },
    {
      id: 'support',
      icon: LifeBuoy,
      title: 'Hỗ trợ',
      description: 'Hotline và gửi báo cáo sự cố cho kỹ thuật',
    },
  ];
  const visible = sections.filter((s) => s.show !== false);
  const current = visible.find((s) => s.id === section);

  // Nút Lưu ở mục có ô nhập; ở danh sách mục chỉ hiện khi còn thay đổi chưa lưu
  const saveButton = ((current && FORM_SECTIONS.includes(current.id)) || dirty) && (
    <Button variant="primary" icon={Save} shortcut="Ctrl S" loading={saving} disabled={!dirty} onClick={() => void submit()}>
      Lưu thay đổi
    </Button>
  );

  if (!current) {
    return (
      <div className="page">
        <PageHeader title="Cài đặt" subtitle="Chọn mục cần xem hoặc chỉnh" actions={saveButton} />
        {error && <Alert className="mb">{error}</Alert>}
        {dirty && (
          <Alert tone="warning" className="mb">
            Có thay đổi chưa lưu — bấm Lưu thay đổi (Ctrl S).
          </Alert>
        )}
        <div className="settings-tiles">
          {visible.map(({ id, icon: Icon, title, description, summary }) => (
            <button key={id} type="button" className="settings-tile" onClick={() => onSection(id)}>
              <span className="settings-tile__icon">
                <Icon size={22} />
              </span>
              <span className="settings-tile__body">
                <span className="settings-tile__title">{title}</span>
                <span className="settings-tile__desc">{description}</span>
                {summary && <span className="settings-tile__summary">{summary}</span>}
              </span>
              <ChevronRight size={18} className="settings-tile__chevron" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  let body: ReactNode;
  switch (current.id) {
    case 'shop':
      body = (
        <Card>
          <FormGrid>
            <Field label="Tên cửa hàng" full>
              <Input value={form.shopName} placeholder="Tên in trên hoá đơn" onChange={(e) => set('shopName', e.target.value)} />
            </Field>
            <Field label="Số điện thoại" error={fe.errors.phone}>
              <PhoneInput value={form.phone} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="Lời chào cuối hoá đơn">
              <Input value={form.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} />
            </Field>
            <Field label="Địa chỉ" full>
              <Input value={form.address} placeholder="Số nhà, đường, xã/phường, tỉnh" onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="Tên wifi" hint="In cuối hoá đơn cho khách — để trống thì không in">
              <Input value={form.wifiName} maxLength={64} placeholder="Tên wifi cho khách" onChange={(e) => set('wifiName', e.target.value)} />
            </Field>
            <Field label="Mật khẩu wifi" hint="Để trống thì không in dòng mật khẩu">
              <Input value={form.wifiPassword} maxLength={64} placeholder="Vd: 12345678" onChange={(e) => set('wifiPassword', e.target.value)} />
            </Field>
          </FormGrid>
        </Card>
      );
      break;
    case 'bank': {
      const qrError = form.bankBin || form.bankAccountNo ? validateVietQr({ bankBin: form.bankBin, accountNo: form.bankAccountNo }) : null;
      const canPreview = !!form.bankBin && !!form.bankAccountNo && !qrError;
      body = (
        <div className="settings-grid">
          <Card>
            <FormGrid>
              <Field label="Ngân hàng" full error={fe.errors.bankBin}>
                <Select value={form.bankBin} onChange={(e) => set('bankBin', e.target.value)}>
                  <option value="">— Chọn ngân hàng —</option>
                  {BANKS.map((b) => (
                    <option key={b.bin} value={b.bin}>
                      {b.shortName} — {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Số tài khoản" error={fe.errors.bankAccountNo ?? (form.bankBin && form.bankAccountNo ? qrError : null)}>
                {/* Số tài khoản: chữ số và chữ cái (tài khoản ảo / định danh — VietQR cho phép), bỏ dấu cách / ký tự lạ */}
                <Input
                  className="mono"
                  maxLength={19}
                  autoComplete="off"
                  value={form.bankAccountNo}
                  onChange={(e) => set('bankAccountNo', e.target.value.replace(/[^0-9A-Za-z]/g, ''))}
                />
              </Field>
              <Field label="Tên chủ tài khoản" hint="Tự chuyển IN HOA không dấu khi lưu">
                <Input value={form.bankAccountName} placeholder="VD: NGUYEN VAN A" onChange={(e) => set('bankAccountName', e.target.value)} />
              </Field>
            </FormGrid>
          </Card>

          <Card
            title={
              <span className="row">
                <QrCode size={18} /> Xem trước mã QR
              </span>
            }
            description={`Quét thử bằng app ngân hàng — số tiền mẫu ${SAMPLE_AMOUNT.toLocaleString('vi-VN')} ₫`}
            className="settings-preview"
          >
            {canPreview ? (
              <Stack gap={14} style={{ alignItems: 'center' }}>
                <VietQrImage bankBin={form.bankBin} accountNo={form.bankAccountNo} amount={SAMPLE_AMOUNT} description="KIEM TRA QR" size={220} />
                <div className="settings-preview__bank">
                  <b>{bank?.shortName}</b>
                  <span className="mono">{form.bankAccountNo}</span>
                  <span>{sanitizeDescription(form.bankAccountName).toUpperCase() || '—'}</span>
                </div>
                <Alert tone="info">Khi quét, app ngân hàng phải hiện đúng tên chủ tài khoản. Nếu sai, kiểm tra lại ngân hàng và số tài khoản.</Alert>
              </Stack>
            ) : (
              <div className="settings-preview__empty">
                <QrCode size={40} />
                <span>Chọn ngân hàng và nhập số tài khoản để xem mã QR</span>
              </div>
            )}
          </Card>
        </div>
      );
      break;
    }
    case 'expiry':
      body = (
        <Card>
          <FormGrid>
            <Field
              label="Cảnh báo trước hạn dùng (ngày)"
              error={fe.errors.expiryWarnDays}
              hint="Sản phẩm quản lý theo lô: báo ở trang Sản phẩm và số đỏ trên menu. Mặc định cho mọi sản phẩm — từng sản phẩm có thể đặt riêng trong form sản phẩm"
            >
              <NumberInput value={form.expiryWarnDays} min={1} max={365} onChange={(v) => set('expiryWarnDays', v)} />
            </Field>
          </FormGrid>
        </Card>
      );
      break;
    case 'devices':
      body = <DevicesSettings />;
      break;
    case 'menu':
      body = <NavVisibilityCard items={navItems} />;
      break;
    case 'software':
      body = (
        <Stack gap={20}>
          <LicenseCard />
          <UpdateCard />
        </Stack>
      );
      break;
    case 'data':
      body = (
        <Stack gap={20}>
          <SyncCard />
          <DataExportCard />
          <OpsCard />
        </Stack>
      );
      break;
    case 'support':
      body = <SupportCard />;
      break;
  }

  return (
    <div className="page">
      <Button variant="ghost" size="sm" icon={ArrowLeft} className="settings-back" onClick={() => onSection(null)}>
        Cài đặt
      </Button>
      <PageHeader title={current.title} subtitle={current.description} actions={saveButton} />
      {error && <Alert className="mb">{error}</Alert>}
      {body}
    </div>
  );
}

/** Bật / tắt từng mục thanh bên — lưu ngay, dùng chung mọi máy của shop. Shop mới mặc định hiện đủ. */
function NavVisibilityCard({ items }: { items: HideableNav[] }) {
  const toast = useToast();
  const { settings, save } = useShopSettings();
  const [busy, setBusy] = useState(false);
  if (!settings) return null;
  const hidden = settings.hiddenNav;

  const apply = async (hiddenNav: string[]) => {
    if (busy) return;
    setBusy(true);
    try {
      await save({ ...settings, hiddenNav });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <PanelLeft size={18} /> Mục hiện trên thanh bên
        </span>
      }
      description="Bỏ chọn để ẩn mục không dùng — ẩn luôn phím tắt của mục đó. Bán hàng và Cài đặt luôn hiện. Áp dụng cho mọi máy của shop."
      actions={
        hidden.length > 0 && (
          <Button size="sm" disabled={busy} onClick={() => void apply([])}>
            Hiện lại tất cả
          </Button>
        )
      }
    >
      <div className="settings-nav-list">
        {items.map(({ id, label, icon: Icon }) => (
          <Checkbox
            key={id}
            checked={!hidden.includes(id)}
            disabled={busy}
            onChange={(show) => void apply(show ? hidden.filter((h) => h !== id) : [...hidden, id])}
            label={
              <span className="row">
                <Icon size={18} /> {label}
              </span>
            }
          />
        ))}
      </div>
    </Card>
  );
}
