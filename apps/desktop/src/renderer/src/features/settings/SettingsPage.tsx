import { useEffect, useState } from 'react';
import { CalendarClock, Landmark, QrCode, Save, Store } from 'lucide-react';
import { BANKS, findBank } from '@pos/shared-types';
import type { ShopSettings } from '@shared/ipc';
import { phoneError, sanitizeDescription, validateVietQr } from '@pos/shared-types';
import { NumberInput, PhoneInput, useFieldErrors, useHotkeys } from '@pos/ui';
import { useFeature } from '../../hooks/useLicense';
import { useShopSettings } from '../../hooks/useShopSettings';
import { Alert, Button, Card, Field, FormGrid, Input, PageHeader, Select, Stack, useToast, VietQrImage } from '@pos/ui';
import { LicenseCard } from '../license/LicenseCard';
import { DataExportCard } from './DataExportCard';
import { SyncCard } from './SyncCard';
import { OpsCard } from './OpsCard';
import { SupportCard } from './SupportCard';
import { UpdateCard } from '../updates/UpdateCard';
import './settings.css';

const SAMPLE_AMOUNT = 10_000;

export function SettingsPage() {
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

  const dirty = !!form && !!settings && JSON.stringify(form) !== JSON.stringify(settings);

  const submit = async () => {
    if (!form || saving) return;
    setError(null);
    const hasBank = !!(form.bankBin || form.bankAccountNo);
    const ok = fe.check({
      phone: phoneError(form.phone),
      bankBin: hasBank && !form.bankBin && 'Chọn ngân hàng nhận tiền',
      bankAccountNo: hasBank && !/^[0-9A-Za-z]{4,19}$/.test(form.bankAccountNo) && 'Số tài khoản phải gồm 4–19 chữ số/chữ cái, không dấu cách',
    });
    if (!ok) return;
    setSaving(true);
    try {
      setForm(await save(form));
      toast.success('Đã lưu cài đặt');
    } catch (e) {
      const msg = (e as Error).message;
      // Lỗi kiểm tra từ máy → đúng ô nếu nhận ra
      if (/^Số điện thoại/.test(msg)) fe.setErrors({ phone: msg });
      else if (/ngân hàng|Ngân hàng/.test(msg)) fe.setErrors({ bankBin: msg });
      else if (/^Số tài khoản/.test(msg)) fe.setErrors({ bankAccountNo: msg });
      else if (/cảnh báo hạn dùng/.test(msg)) fe.setErrors({ expiryWarnDays: msg });
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  useHotkeys({ 'Ctrl+s': () => void submit() });

  if (!form) return null;

  const set = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) => {
    setForm((f) => f && { ...f, [key]: value });
    fe.clear(key as 'phone');
  };
  const bank = findBank(form.bankBin);
  const qrError = form.bankBin || form.bankAccountNo ? validateVietQr({ bankBin: form.bankBin, accountNo: form.bankAccountNo }) : null;
  const canPreview = !!form.bankBin && !!form.bankAccountNo && !qrError;

  return (
    <div className="page">
      <PageHeader
        title="Cài đặt"
        subtitle="Thông tin in trên hoá đơn và tài khoản nhận chuyển khoản VietQR"
        actions={
          <Button variant="primary" icon={Save} shortcut="Ctrl S" loading={saving} disabled={!dirty} onClick={() => void submit()}>
            Lưu thay đổi
          </Button>
        }
      />

      {error && <Alert className="mb">{error}</Alert>}

      <div className="settings-grid">
        <Stack gap={20}>
          <LicenseCard />
          <Card
            title={
              <span className="row">
                <Store size={18} /> Thông tin cửa hàng
              </span>
            }
            description="Hiển thị trên thanh bên và in trên hoá đơn"
          >
            <FormGrid>
              <Field label="Tên cửa hàng" full>
                <Input value={form.shopName} placeholder="VD: Linh Kiện PC Minh Phát" onChange={(e) => set('shopName', e.target.value)} />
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
                <Input value={form.wifiName} maxLength={64} placeholder="Vd: TraSuaMoHang" onChange={(e) => set('wifiName', e.target.value)} />
              </Field>
              <Field label="Mật khẩu wifi" hint="Để trống thì không in dòng mật khẩu">
                <Input value={form.wifiPassword} maxLength={64} placeholder="Vd: 12345678" onChange={(e) => set('wifiPassword', e.target.value)} />
              </Field>
            </FormGrid>
          </Card>

          <Card
            title={
              <span className="row">
                <Landmark size={18} /> Tài khoản nhận chuyển khoản
              </span>
            }
            description="Dùng để tạo mã VietQR khi khách thanh toán chuyển khoản"
          >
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

          {batchAllowed && (
            <Card
              title={
                <span className="row">
                  <CalendarClock size={18} /> Hạn sử dụng
                </span>
              }
              description="Sản phẩm quản lý theo lô: báo trước khi lô hàng hết hạn (ở trang Sản phẩm và số đỏ trên menu)"
            >
              <FormGrid>
                <Field label="Cảnh báo trước hạn dùng (ngày)" error={fe.errors.expiryWarnDays} hint="Mặc định cho mọi sản phẩm — từng sản phẩm có thể đặt riêng trong form sản phẩm">
                  <NumberInput value={form.expiryWarnDays} min={1} max={365} onChange={(v) => set('expiryWarnDays', v)} />
                </Field>
              </FormGrid>
            </Card>
          )}
        </Stack>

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

      <Stack gap={20} style={{ marginTop: 20 }}>
        <SyncCard />
        <DataExportCard />
        <SupportCard />
        <OpsCard />
        <UpdateCard />
      </Stack>
    </div>
  );
}
