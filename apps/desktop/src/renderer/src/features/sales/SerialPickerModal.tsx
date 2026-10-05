import { useEffect, useState } from 'react';
import { PackageX, ScanBarcode } from 'lucide-react';
import type { Product, ProductSerial } from '@pos/shared-types';
import { formatDateTime } from '../../lib/format';
import { EmptyState, Field, Input, Modal, Stack, TableWrap } from '@pos/ui';

interface Props {
  product: Product;
  /** Serial đã có trong giỏ, không cho chọn lại. */
  excludeIds: Set<string>;
  onPick: (serial: ProductSerial) => void;
  onClose: () => void;
}

/** Chọn serial khi bán sản phẩm quản lý theo serial: quét serial hoặc bấm chọn trong danh sách. */
export function SerialPickerModal({ product, excludeIds, onPick, onClose }: Props) {
  const [serials, setSerials] = useState<ProductSerial[] | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.pos.stock.listSerials(product.id, 'in_stock').then((list) => setSerials(list.filter((s) => !excludeIds.has(s.id))));
    // excludeIds chỉ cần lấy lúc mở modal.
  }, [product.id]);

  const q = filter.trim().toUpperCase();
  const visible = (serials ?? []).filter((s) => !q || s.serial.includes(q));

  const submit = () => {
    const exact = visible.find((s) => s.serial === q);
    const pick = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (pick) onPick(pick);
    else setError(q ? `Không có serial "${q}" trong kho của sản phẩm này` : 'Quét hoặc chọn một serial');
  };

  return (
    <Modal title="Chọn serial" subtitle={`${product.name} · còn ${serials?.length ?? '…'} trong kho`} size="sm" onClose={onClose} onSubmit={submit}>
      <Stack>
        <Field error={error}>
          <Input
            autoFocus
            icon={ScanBarcode}
            className="mono"
            placeholder="Quét hoặc gõ serial rồi Enter"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <TableWrap maxHeight={300}>
          {serials && visible.length === 0 ? (
            <EmptyState icon={PackageX} title={q ? 'Không có serial khớp' : 'Hết hàng'} description={q ? undefined : 'Nhập kho thêm serial cho sản phẩm này.'} />
          ) : (
            <table className="ui-table ui-table--compact">
              <tbody>
                {visible.map((s) => (
                  <tr key={s.id} className="is-clickable" onClick={() => onPick(s)}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {s.serial}
                    </td>
                    <td className="muted num">nhập {formatDateTime(s.receivedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </TableWrap>
      </Stack>
    </Modal>
  );
}
