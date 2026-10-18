import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, RefreshCw } from 'lucide-react';
import type { ShopTypePreset } from '@pos/shared-types';
import type { OrderDetail, PrinterInfo, PrinterSettings, ReceiptQrMode, ShopSettings } from '@shared/ipc';
import { receiptHtml, receiptQr, RECEIPT_SHOW_DEFAULTS, RECEIPT_SHOW_LABELS, type ReceiptShow } from '@shared/receipt';
import { Button, Card, Checkbox, Field, FormGrid, IconButton, Row, Segmented, Select, Stack, useToast } from '@pos/ui';
import { useFeature, useShopType } from '../../hooks/useLicense';
import { ReceiptPreview } from './ReceiptPreview';
import './printing.css';

type SampleKind = 'fnb' | 'service' | 'warranty' | 'goods';

/** Hoá đơn mẫu nào hợp loại hình: quán (bàn + topping), nail / spa (dịch vụ + ghế), linh kiện (serial + bảo hành), bán lẻ thường. */
function sampleKind(shop: ShopTypePreset): SampleKind {
  if (shop.vertical === 'fnb') return shop.kitchen ? 'fnb' : 'service';
  return shop.warranty ? 'warranty' : 'goods';
}

/** Đơn mẫu để xem trước bố cục hoá đơn (không ghi vào DB). */
function sampleOrder(kind: SampleKind, seatLabel: string): OrderDetail {
  const now = new Date().toISOString();
  const meta = { createdAt: now, updatedAt: now, deletedAt: null, version: 1, deviceId: 'preview' };
  const item = (id: string, productName: string, qty: number, unitPrice: number, discount: number, warrantyMonths: number, serialNumber: string | null) => ({
    ...meta,
    id,
    orderId: 'o',
    productId: id,
    productName,
    serialId: serialNumber ? id : null,
    serialNumber,
    qty,
    unitPrice,
    discount,
    lineTotal: qty * unitPrice - discount,
    warrantyMonths,
    note: null,
    kitchenSentAt: null,
    timeSessionId: null,
    options: [],
  });
  const items =
    kind === 'fnb'
      ? [
          {
            ...item('1', 'Trà sữa trân châu', 1, 41_000, 0, 0, null),
            options: [
              { group: 'Size', name: 'Size L', price: 6_000 },
              { group: 'Topping', name: 'Trân châu đen', price: 5_000 },
            ],
          },
          item('2', 'Cà phê sữa đá', 2, 25_000, 0, 0, null),
        ]
      : kind === 'service'
        ? [item('1', 'Sơn gel móng tay', 1, 150_000, 0, 0, null), item('2', 'Massage tay 15 phút', 1, 80_000, 0, 0, null)]
        : kind === 'warranty'
          ? [item('1', 'Intel Core i5-12400F', 1, 2_900_000, 100_000, 36, 'SN0001A'), item('2', 'Cáp HDMI 2.1 Ugreen 2m', 2, 120_000, 0, 6, null)]
          : [item('1', 'Sữa tươi Vinamilk 1L', 2, 32_000, 0, 0, null), item('2', 'Mì Hảo Hảo (thùng 30 gói)', 1, 115_000, 0, 0, null)];
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const discount = kind === 'warranty' ? 40_000 : 0;
  return {
    order: {
      ...meta,
      id: 'o',
      code: 'HD2610030001',
      customerId: 'c',
      staffId: 's',
      status: 'paid',
      subtotal,
      discount,
      total: subtotal - discount,
      paidAmount: subtotal - discount,
      note: null,
      paidAt: now,
      tableId: null,
    },
    items,
    payments: [{ ...meta, id: 'p', orderId: 'o', method: 'cash', amount: subtotal - discount, status: 'confirmed', bankTxnId: null, confirmedAt: now }],
    customer: { ...meta, id: 'c', name: 'Nguyễn Văn An', phone: '0912345678', email: null, address: null, note: null },
    staffName: 'Chủ cửa hàng',
    tableName: kind === 'fnb' || kind === 'service' ? `${seatLabel} 5` : null,
  };
}

/** Khối cần dữ liệu ở Thông tin cửa hàng — chưa nhập thì có bật cũng không in. */
const NEEDS_SHOP: Partial<Record<keyof ReceiptShow, (s: ShopSettings) => boolean>> = {
  shopName: (s) => !!s.shopName.trim(),
  address: (s) => !!s.address.trim(),
  phone: (s) => !!s.phone.trim(),
  wifi: (s) => !!(s.wifiName?.trim() || s.wifiPassword?.trim()),
  footer: (s) => !!s.receiptFooter.trim(),
};

export function PrinterSettingsCard({ shop }: { shop: ShopSettings }) {
  const toast = useToast();
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [settings, setSettings] = useState<PrinterSettings | null>(null);
  const [testing, setTesting] = useState(false);
  const shopType = useShopType();
  const tableMap = useFeature('tableMap');
  const kind = sampleKind(shopType);
  const sample = useMemo(() => sampleOrder(kind, shopType.seatLabel), [kind, shopType.seatLabel]);
  // Ô chọn in theo loại hình: không có sơ đồ chỗ thì bỏ "Bàn", không bán hàng bảo hành thì bỏ "Serial & bảo hành"
  const showLabels = RECEIPT_SHOW_LABELS.filter(({ key }) => (key !== 'table' || tableMap) && (key !== 'serialWarranty' || shopType.warranty)).map((l) =>
    l.key === 'table' ? { ...l, label: shopType.seatLabel } : l.key === 'options' ? { ...l, label: kind === 'fnb' ? l.label : `Tuỳ chọn ${shopType.itemLabel}` } : l,
  );

  const loadPrinters = () => void window.pos.printer.list().then(setPrinters);

  useEffect(() => {
    loadPrinters();
    void window.pos.printer.getSettings().then(setSettings);
  }, []);

  // Xem trước: hoá đơn mẫu đã thanh toán → chỉ có QR khi chọn "Mọi hoá đơn"
  const [qrDataUrl, setQrDataUrl] = useState<string | undefined>();
  const qrPayload = settings ? receiptQr(sample, shop, settings.receiptQr) : null;
  useEffect(() => {
    if (!qrPayload) return setQrDataUrl(undefined);
    let alive = true;
    void QRCode.toDataURL(qrPayload, { errorCorrectionLevel: 'M', margin: 1, width: 360 }).then((u) => alive && setQrDataUrl(u));
    return () => {
      alive = false;
    };
  }, [qrPayload]);

  const preview = useMemo(
    () =>
      settings
        ? receiptHtml(sample, shop, {
            paperWidth: settings.paperWidth,
            cash: { received: Math.ceil(sample.order.total / 100_000) * 100_000, change: Math.ceil(sample.order.total / 100_000) * 100_000 - sample.order.total },
            qrDataUrl,
            show: settings.receiptShow,
            seatLabel: shopType.seatLabel,
            itemLabel: shopType.itemLabel,
          })
        : '',
    [settings, shop, qrDataUrl, sample, shopType],
  );

  if (!settings) return null;

  /** Cài đặt máy in lưu ngay khi đổi (không cần bấm Lưu). */
  const update = async (patch: Partial<PrinterSettings>) => {
    try {
      setSettings(await window.pos.printer.updateSettings({ ...settings, ...patch }));
    } catch (e) {
      toast.error('Không lưu được cài đặt máy in', (e as Error).message);
    }
  };

  const printTest = async () => {
    setTesting(true);
    try {
      await window.pos.printer.printTest();
      toast.success('Đã gửi trang in thử');
    } catch (e) {
      toast.error('In thử thất bại', (e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <Printer size={18} /> Máy in hoá đơn
        </span>
      }
      description="Lưu ngay khi thay đổi · cài đặt riêng cho máy tính này"
      actions={
        <Button icon={Printer} loading={testing} onClick={() => void printTest()}>
          In thử
        </Button>
      }
    >
      <div className="printer-layout">
        <Stack gap={16}>
          <Field label="Máy in" hint={printers.length === 0 ? 'Không thấy máy in nào — kiểm tra đã cài driver chưa' : undefined}>
            <Row>
              <Select value={settings.printerName} onChange={(e) => void update({ printerName: e.target.value })}>
                <option value="">Máy in mặc định của Windows</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName}
                  </option>
                ))}
                {settings.printerName && !printers.some((p) => p.name === settings.printerName) && (
                  <option value={settings.printerName}>{settings.printerName} (không tìm thấy)</option>
                )}
              </Select>
              <IconButton icon={RefreshCw} label="Tải lại danh sách máy in" variant="secondary" onClick={loadPrinters} />
            </Row>
          </Field>
          <FormGrid>
            <Field label="Khổ giấy">
              <Segmented
                value={String(settings.paperWidth) as '80' | '58'}
                onChange={(v) => void update({ paperWidth: Number(v) as 80 | 58 })}
                items={[
                  { id: '80', label: 'K80 · 80mm' },
                  { id: '58', label: 'K58 · 58mm' },
                ]}
              />
            </Field>
            <Field label="Số liên">
              <Select value={settings.copies} onChange={(e) => void update({ copies: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} liên
                  </option>
                ))}
              </Select>
            </Field>
          </FormGrid>
          <Field
            label="Mã QR chuyển khoản ở cuối hoá đơn"
            hint={
              !shop.bankBin || !shop.bankAccountNo
                ? 'Chưa có tài khoản ngân hàng — nhập ở mục Thông tin cửa hàng phía trên thì mới in được mã QR'
                : settings.receiptQr === 'always'
                  ? 'Hoá đơn đã thanh toán in QR tài khoản không kèm số tiền (để khách không chuyển trùng)'
                  : 'Đơn chờ chuyển khoản và phiếu tạm tính in QR kèm số tiền + mã đơn — khách quét là đủ tiền, đúng nội dung'
            }
          >
            <Select value={settings.receiptQr} onChange={(e) => void update({ receiptQr: e.target.value as ReceiptQrMode })}>
              <option value="unpaid">Đơn chưa thanh toán + phiếu tạm tính (kèm số tiền)</option>
              <option value="always">Mọi hoá đơn (đã thanh toán: chỉ in tài khoản)</option>
              <option value="off">Không in mã QR</option>
            </Select>
          </Field>
          {/* div thay vì Field: Field là <label>, lồng các ô chọn bên trong sẽ bấm nhầm */}
          <div className="ui-field" role="group" aria-label="Thông tin in trên hoá đơn">
            <span className="ui-field__label">Thông tin in trên hoá đơn</span>
            <div className="receipt-show-grid">
              {showLabels.map(({ key, label }) => {
                const missing = NEEDS_SHOP[key] && !NEEDS_SHOP[key]!(shop);
                return (
                  <Checkbox
                    key={key}
                    checked={settings.receiptShow[key]}
                    onChange={(v) => void update({ receiptShow: { ...settings.receiptShow, [key]: v } })}
                    label={
                      <>
                        {label}
                        {missing && <span className="muted"> (chưa nhập)</span>}
                      </>
                    }
                  />
                );
              })}
            </div>
            {RECEIPT_SHOW_LABELS.some(({ key }) => settings.receiptShow[key] !== RECEIPT_SHOW_DEFAULTS[key]) && (
              <Button size="sm" variant="ghost" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => void update({ receiptShow: RECEIPT_SHOW_DEFAULTS })}>
                In lại đầy đủ như mặc định
              </Button>
            )}
            <span className="ui-field__hint">Bỏ chọn để không in — bản xem trước bên cạnh đổi ngay. Mã đơn, danh sách món và tổng tiền luôn được in.</span>
          </div>
          <Checkbox checked={settings.autoPrint} onChange={(v) => void update({ autoPrint: v })} label="Tự động in hoá đơn sau khi thanh toán" />
          <p className="muted" style={{ fontSize: 13 }}>
            Két tiền nối vào máy in này: bật “Tự mở két khi thu tiền mặt xong” ở thẻ Ngăn kéo đựng tiền bên dưới — app tự gửi lệnh mở két, không cần chỉnh driver.
          </p>
        </Stack>
        <div className="printer-preview">
          <ReceiptPreview html={preview} paperWidth={settings.paperWidth} />
        </div>
      </div>
    </Card>
  );
}
