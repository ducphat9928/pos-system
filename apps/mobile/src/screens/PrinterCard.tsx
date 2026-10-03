import { useState } from 'react';
import { Bluetooth, Printer } from 'lucide-react';
import { Alert, Button, Card, Stack, useToast } from '@pos/ui';
import type { ShopSettings } from '@shared/ipc';
import { BtPrinter, savedPrinter, savePrinter, type BtPrinterInfo } from '../native';
import { printTestPage } from '../print';

/**
 * Tab Thêm (chỉ bản APK): chọn máy in Bluetooth để in hoá đơn thẳng, không qua hộp thoại in.
 * Máy POS Sunmi: chọn "InnerPrinter" (máy in gắn sẵn). Máy in rời: ghép đôi trong Cài đặt Bluetooth của Android trước.
 */
export function PrinterCard({ settings }: { settings: ShopSettings }) {
  const toast = useToast();
  const [current, setCurrent] = useState<BtPrinterInfo | null>(savedPrinter);
  const [list, setList] = useState<BtPrinterInfo[] | null>(null);
  const [busy, setBusy] = useState<'list' | 'test' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function find() {
    setBusy('list');
    setError(null);
    try {
      const { printers } = await BtPrinter.list();
      // Máy in gắn sẵn (Sunmi) lên đầu
      setList([...printers].sort((a, b) => Number(b.inner) - Number(a.inner)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function pick(p: BtPrinterInfo | null) {
    savePrinter(p);
    setCurrent(p);
    setList(null);
  }

  async function test() {
    setBusy('test');
    try {
      await printTestPage(settings, current?.name ?? 'Máy in của Android');
      toast.success('Đã gửi trang in thử');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Máy in hoá đơn">
      <Stack gap={10}>
        <div>
          {current ? (
            <>
              In thẳng tới <b>{current.inner ? 'máy in gắn sẵn (Sunmi)' : current.name}</b>
              <span className="m-muted m-small"> · {current.address}</span>
            </>
          ) : (
            <span className="m-muted">Chưa chọn — in qua hộp thoại in của Android.</span>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        {list && (
          <div className="m-list">
            {list.length === 0 && <div className="m-list__row m-muted">Chưa có máy in nào đã ghép đôi — vào Cài đặt → Bluetooth của Android để ghép.</div>}
            {list.map((p) => (
              <button key={p.address} type="button" className="m-list__row" onClick={() => pick(p)}>
                <span className="m-list__main">
                  <b>{p.inner ? 'Máy in gắn sẵn (Sunmi)' : p.name}</b>
                  <span className="m-muted m-small mono">{p.address}</span>
                </span>
              </button>
            ))}
            {current && (
              <button type="button" className="m-list__row m-muted" onClick={() => pick(null)}>
                Không dùng máy in Bluetooth
              </button>
            )}
          </div>
        )}
        <div className="m-pay">
          <Button variant="secondary" icon={Bluetooth} loading={busy === 'list'} onClick={() => void find()}>
            Chọn máy in
          </Button>
          <Button variant="secondary" icon={Printer} loading={busy === 'test'} onClick={() => void test()}>
            In thử
          </Button>
        </div>
      </Stack>
    </Card>
  );
}
