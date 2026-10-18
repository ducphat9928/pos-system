import { useEffect, useState } from 'react';
import { RefreshCw, Tag } from 'lucide-react';
import type { LabelSettings, PrinterInfo } from '@shared/ipc';
import { Card, Checkbox, Field, FormGrid, IconButton, Row, Select, Stack, useToast } from '@pos/ui';

/**
 * Máy in tem (thường là máy riêng, khác máy in hoá đơn) — lưu ngay khi đổi, riêng từng máy tính.
 * barcode = loại hình có in tem mã vạch; không có (cafe chỉ in tem ly) thì gọi chung là "Máy in tem".
 */
export function LabelSettingsCard({ barcode = true }: { barcode?: boolean }) {
  const toast = useToast();
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [s, setS] = useState<LabelSettings | null>(null);

  const loadPrinters = () => void window.pos.printer.list().then(setPrinters);
  useEffect(() => {
    loadPrinters();
    void window.pos.labels.getSettings().then(setS);
  }, []);

  if (!s) return null;
  const update = async (patch: Partial<LabelSettings>) => {
    try {
      setS(await window.pos.labels.updateSettings({ ...s, ...patch }));
    } catch (e) {
      toast.error('Không lưu được cài đặt máy in tem', (e as Error).message);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <Tag size={18} /> {barcode ? 'Máy in tem mã vạch' : 'Máy in tem'}
        </span>
      }
      description={barcode ? 'In tem dán sản phẩm (Sản phẩm → In tem) · lưu ngay khi thay đổi' : 'Máy in dùng cho tem dán ly · lưu ngay khi thay đổi'}
    >
      <Stack gap={14}>
        <FormGrid>
          <Field label="Máy in tem">
            <Row>
              <Select value={s.printerName} onChange={(e) => void update({ printerName: e.target.value })}>
                <option value="">Máy in mặc định của Windows</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName}
                  </option>
                ))}
              </Select>
              <IconButton icon={RefreshCw} label="Tải lại danh sách máy in" onClick={loadPrinters} />
            </Row>
          </Field>
          {/* Khổ / nội dung dưới đây là của tem mã vạch — tem ly có cài đặt riêng ở thẻ Tem dán ly */}
          {barcode && (
            <Field label="Khổ tem" hint="Đặt cùng khổ trong driver máy in tem (Printing Preferences → Paper)">
              <Select value={s.size} onChange={(e) => void update({ size: e.target.value as LabelSettings['size'] })}>
                <option value="40x30">40 × 30 mm (phổ biến)</option>
                <option value="50x30">50 × 30 mm</option>
                <option value="35x22">35 × 22 mm (tem nhỏ, 2 tem / hàng)</option>
              </Select>
            </Field>
          )}
        </FormGrid>
        {barcode && (
          <Row gap={20} style={{ flexWrap: 'wrap' }}>
            <Checkbox checked={s.showPrice} onChange={(v) => void update({ showPrice: v })} label="In giá bán" />
            <Checkbox checked={s.showShopName} onChange={(v) => void update({ showShopName: v })} label="In tên cửa hàng" />
          </Row>
        )}
      </Stack>
    </Card>
  );
}
