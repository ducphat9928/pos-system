import { useEffect, useState } from 'react';
import { RefreshCw, Tag } from 'lucide-react';
import type { LabelSettings, PrinterInfo } from '@shared/ipc';
import { Card, Checkbox, Field, FormGrid, IconButton, Row, Select, Stack, useToast } from '@pos/ui';

/** Máy in tem mã vạch (thường là máy riêng, khác máy in hoá đơn) — lưu ngay khi đổi, riêng từng máy tính. */
export function LabelSettingsCard() {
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
          <Tag size={18} /> Máy in tem mã vạch
        </span>
      }
      description="In tem dán sản phẩm (Sản phẩm → In tem) · lưu ngay khi thay đổi"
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
          <Field label="Khổ tem" hint="Đặt cùng khổ trong driver máy in tem (Printing Preferences → Paper)">
            <Select value={s.size} onChange={(e) => void update({ size: e.target.value as LabelSettings['size'] })}>
              <option value="40x30">40 × 30 mm (phổ biến)</option>
              <option value="50x30">50 × 30 mm</option>
              <option value="35x22">35 × 22 mm (tem nhỏ, 2 tem / hàng)</option>
            </Select>
          </Field>
        </FormGrid>
        <Row gap={20} style={{ flexWrap: 'wrap' }}>
          <Checkbox checked={s.showPrice} onChange={(v) => void update({ showPrice: v })} label="In giá bán" />
          <Checkbox checked={s.showShopName} onChange={(v) => void update({ showShopName: v })} label="In tên cửa hàng" />
        </Row>
      </Stack>
    </Card>
  );
}
