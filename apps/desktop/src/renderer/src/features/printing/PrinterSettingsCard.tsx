import { useEffect, useMemo, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import type { OrderDetail, PrinterInfo, PrinterSettings, ShopSettings } from '@shared/ipc';
import { receiptHtml } from '@shared/receipt';
import { Button, Card, Checkbox, Field, FormGrid, IconButton, Row, Segmented, Select, Stack, useToast } from '@pos/ui';
import { ReceiptPreview } from './ReceiptPreview';
import './printing.css';

/** Đơn mẫu để xem trước bố cục hoá đơn (không ghi vào DB). */
function sampleOrder(): OrderDetail {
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
  const items = [
    item('1', 'Intel Core i5-12400F', 1, 2_900_000, 100_000, 36, 'SN0001A'),
    item('2', 'Cáp HDMI 2.1 Ugreen 2m', 2, 120_000, 0, 6, null),
  ];
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  return {
    order: {
      ...meta,
      id: 'o',
      code: 'HD2610030001',
      customerId: 'c',
      staffId: 's',
      status: 'paid',
      subtotal,
      discount: 40_000,
      total: subtotal - 40_000,
      paidAmount: subtotal - 40_000,
      note: null,
      paidAt: now,
      tableId: null,
    },
    items,
    payments: [{ ...meta, id: 'p', orderId: 'o', method: 'cash', amount: subtotal - 40_000, status: 'confirmed', bankTxnId: null, confirmedAt: now }],
    customer: { ...meta, id: 'c', name: 'Nguyễn Văn An', phone: '0912345678', email: null, address: null, note: null },
    staffName: 'Chủ cửa hàng',
    tableName: null,
  };
}

export function PrinterSettingsCard({ shop }: { shop: ShopSettings }) {
  const toast = useToast();
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [settings, setSettings] = useState<PrinterSettings | null>(null);
  const [testing, setTesting] = useState(false);

  const loadPrinters = () => void window.pos.printer.list().then(setPrinters);

  useEffect(() => {
    loadPrinters();
    void window.pos.printer.getSettings().then(setSettings);
  }, []);

  const preview = useMemo(
    () => (settings ? receiptHtml(sampleOrder(), shop, { paperWidth: settings.paperWidth, cash: { received: 3_000_000, change: 60_000 } }) : ''),
    [settings, shop],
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
