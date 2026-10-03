import { useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import type { TableQr } from '@shared/ipc';
import { Alert, Button, Modal, useToast } from '@pos/ui';
import './qr.css';

/** Mã QR gọi món của một bàn: xem, in ra máy in hoá đơn, đổi mã mới (mã cũ đã in hết dùng được). */
export function TableQrModal({ tableId, tableName, onClose }: { tableId: string; tableName: string; onClose: () => void }) {
  const toast = useToast();
  const [qr, setQr] = useState<TableQr | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'print' | 'rotate' | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);

  useEffect(() => {
    window.pos.qr.tableQr(tableId).then(setQr, (e: Error) => setError(e.message));
  }, [tableId]);

  const print = async () => {
    setBusy('print');
    try {
      await window.pos.qr.printTables([tableId]);
      toast.success(`Đã in mã QR ${tableName}`);
    } catch (e) {
      toast.error('Không in được', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const rotate = async () => {
    setBusy('rotate');
    try {
      setQr(await window.pos.qr.tableQr(tableId, true));
      setConfirmRotate(false);
      toast.success('Đã đổi mã mới — nhớ in lại và dán lên bàn');
    } catch (e) {
      toast.error('Không đổi được mã', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title={`Mã QR gọi món · ${tableName}`}
      size="sm"
      onClose={onClose}
      footer={
        confirmRotate ? (
          <>
            <Button variant="ghost" onClick={() => setConfirmRotate(false)}>
              Không đổi
            </Button>
            <Button variant="danger" icon={RefreshCw} loading={busy === 'rotate'} onClick={() => void rotate()}>
              Đổi mã mới
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" icon={RefreshCw} disabled={!qr} onClick={() => setConfirmRotate(true)}>
              Đổi mã
            </Button>
            <span className="spacer" />
            <Button variant="primary" icon={Printer} disabled={!qr} loading={busy === 'print'} onClick={() => void print()}>
              In mã QR
            </Button>
          </>
        )
      }
    >
      {error ? (
        <Alert>{error}</Alert>
      ) : confirmRotate ? (
        <Alert tone="warning">Mã cũ đã in sẽ không dùng được nữa (vd bị chụp lại để gọi món từ xa). Sau khi đổi phải in lại mã dán lên bàn.</Alert>
      ) : (
        <div className="table-qr">
          {qr ? <img src={qr.dataUrl} alt={`Mã QR ${tableName}`} /> : <div style={{ height: 220 }} />}
          <div>Khách quét bằng camera điện thoại để xem thực đơn và gọi món — món vào đơn của bàn khi nhân viên bấm Nhận.</div>
          {qr && <div className="table-qr__url">{qr.url}</div>}
        </div>
      )}
    </Modal>
  );
}
