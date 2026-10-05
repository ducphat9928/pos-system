import { useEffect, useState } from 'react';
import { Printer, Tag } from 'lucide-react';
import type { Product } from '@pos/shared-types';
import type { LabelSettings } from '@shared/ipc';
import { Alert, Button, Field, Modal, NumberInput, Stack, useToast } from '@pos/ui';
import './printing.css';

/** 1mm ở 96dpi. */
const MM = 96 / 25.4;
const SIZE_PX: Record<LabelSettings['size'], { w: number; h: number }> = {
  '40x30': { w: 40, h: 30 },
  '50x30': { w: 50, h: 30 },
  '35x22': { w: 35, h: 22 },
};

/** In tem mã vạch cho một sản phẩm: chọn số tem (mặc định = tồn kho), xem trước, in qua máy in tem. */
export function LabelPrintModal({ product, defaultCopies, onClose }: { product: Product; defaultCopies?: number; onClose: () => void }) {
  const toast = useToast();
  const [copies, setCopies] = useState(Math.min(Math.max(defaultCopies ?? product.stockQty, 1), 500));
  const [settings, setSettings] = useState<LabelSettings | null>(null);
  const [html, setHtml] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [copiesError, setCopiesError] = useState<string | null>(null);

  useEffect(() => {
    void window.pos.labels.getSettings().then(setSettings);
    // Xem trước 1 tem là đủ (các tem giống nhau)
    void window.pos.labels.preview([{ productId: product.id, copies: 1 }]).then(setHtml, (e: Error) => setError(e.message));
  }, [product.id]);

  const print = async () => {
    setError(null);
    if (!Number.isInteger(copies) || copies < 1 || copies > 500) return setCopiesError('Số tem từ 1 đến 500');
    setPrinting(true);
    try {
      const n = await window.pos.labels.print([{ productId: product.id, copies }]);
      toast.success(`Đã gửi in ${n} tem`, product.name);
      onClose();
    } catch (e) {
      const msg = (e as Error).message;
      if (/^Số tem|^In tối đa/.test(msg)) setCopiesError(msg);
      else setError(msg);
    } finally {
      setPrinting(false);
    }
  };

  const size = settings ? SIZE_PX[settings.size] : SIZE_PX['40x30'];
  // Phóng to 2 lần để xem rõ
  const scale = 2;
  return (
    <Modal
      title={
        <span className="row">
          <Tag size={18} /> In tem mã vạch
        </span>
      }
      subtitle={product.name}
      size="md"
      onClose={onClose}
      onSubmit={() => void print()}
      footer={
        <>
          <span className="muted" style={{ fontSize: 13, marginRight: 'auto' }}>
            {settings ? `Khổ ${settings.size} mm · ${settings.printerName || 'máy in mặc định'} — đổi ở Cài đặt → Máy in tem` : ''}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={Printer} loading={printing}>
            In {copies} tem
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        <div className="label-preview">
          <div style={{ width: size.w * MM * scale, height: size.h * MM * scale }}>
            {html && (
              <iframe
                title="Xem trước tem"
                srcDoc={html}
                sandbox=""
                className="label-preview__frame"
                style={{ width: size.w * MM, height: size.h * MM, transform: `scale(${scale})`, transformOrigin: '0 0' }}
              />
            )}
          </div>
        </div>
        <Field label="Số tem" required error={copiesError} hint={`Tồn kho hiện tại: ${product.stockQty} ${product.unit}`}>
          <NumberInput
            autoFocus
            min={1}
            max={500}
            value={copies}
            onChange={(v) => {
              setCopies(v);
              setCopiesError(null);
            }}
            right="tem"
          />
        </Field>
        {!product.barcode && <Alert tone="info">Sản phẩm chưa có mã vạch — tem in mã SKU {product.sku} dạng Code 128 (máy quét vẫn đọc được).</Alert>}
      </Stack>
    </Modal>
  );
}
