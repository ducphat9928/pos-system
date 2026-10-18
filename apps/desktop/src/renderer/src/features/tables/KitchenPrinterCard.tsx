import { useEffect, useState } from 'react';
import { ChefHat, Printer, RefreshCw } from 'lucide-react';
import type { KitchenPrinterSettings, PrinterInfo } from '@shared/ipc';
import { Button, Card, Checkbox, Field, FormGrid, IconButton, Row, Segmented, Select, Stack, useToast } from '@pos/ui';

/** Máy in phiếu bếp / bar (gói có kitchenPrint) — lưu ngay khi đổi, riêng cho máy này. */
export function KitchenPrinterCard() {
  const toast = useToast();
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [settings, setSettings] = useState<KitchenPrinterSettings | null>(null);
  const [testing, setTesting] = useState(false);

  const loadPrinters = () => void window.pos.printer.list().then(setPrinters);
  useEffect(() => {
    loadPrinters();
    void window.pos.tables.getKitchenPrinter().then(setSettings);
  }, []);

  if (!settings) return null;

  const update = async (patch: Partial<KitchenPrinterSettings>) => {
    try {
      setSettings(await window.pos.tables.updateKitchenPrinter({ ...settings, ...patch }));
    } catch (e) {
      toast.error('Không lưu được cài đặt máy in bếp', (e as Error).message);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      await window.pos.tables.printKitchenTest();
      toast.success('Đã gửi phiếu bếp in thử');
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
          <ChefHat size={18} /> Máy in bếp / bar
        </span>
      }
      description="In phiếu bếp khi bấm “Gửi bếp” ở màn bàn · máy in LAN cài trong Windows như máy in thường"
      actions={
        <Button icon={Printer} loading={testing} onClick={() => void test()}>
          In thử
        </Button>
      }
    >
      <Stack gap={16}>
        <Checkbox checked={settings.enabled} onChange={(v) => void update({ enabled: v })} label="In phiếu bếp trên máy này" />
        <Field label="Máy in bếp">
          <Row>
            <Select value={settings.printerName} disabled={!settings.enabled} onChange={(e) => void update({ printerName: e.target.value })}>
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
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} liên
                </option>
              ))}
            </Select>
          </Field>
        </FormGrid>
        <Checkbox
          checked={settings.printNotes}
          disabled={!settings.enabled}
          onChange={(v) => void update({ printNotes: v })}
          label="In ghi chú món trên phiếu bếp (ít đá, không hành…)"
        />
      </Stack>
    </Card>
  );
}
