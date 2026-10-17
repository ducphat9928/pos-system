import { useEffect, useState } from 'react';
import type { ExpiringBatch } from '@shared/ipc';
import { Alert, Badge, Button, Modal, TableWrap } from '@pos/ui';
import { expiryBadge, formatExpiry } from './StockModal';

/**
 * Cảnh báo lô còn hàng đã / sắp hết hạn (theo số ngày cảnh báo của từng sản phẩm, mặc định ở Cài đặt) — chỉ hiện khi có.
 * Bấm tên sản phẩm để mở nhập kho / xem lô.
 */
export function ExpiringBatchesAlert({ reloadKey, onOpenProduct }: { reloadKey: unknown; onOpenProduct: (productId: string) => void }) {
  const [list, setList] = useState<ExpiringBatch[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void window.pos.stock.expiringBatches().then(setList);
  }, [reloadKey]);

  if (list.length === 0) return null;
  const expired = list.filter((b) => b.expired).length;

  return (
    <>
      <Alert tone={expired ? 'danger' : 'warning'} className="mb">
        <span className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>
            {expired > 0 && <b>{expired} lô đã hết hạn (không bán được). </b>}
            {list.length - expired > 0 && `${list.length - expired} lô sắp hết hạn — nên ưu tiên bán / khuyến mãi.`}
          </span>
          <Button size="sm" onClick={() => setOpen(true)}>
            Xem danh sách
          </Button>
        </span>
      </Alert>
      {open && (
        <Modal title="Lô đã / sắp hết hạn" size="lg" onClose={() => setOpen(false)}>
          <TableWrap maxHeight={420}>
            <table className="ui-table ui-table--compact">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Số lô</th>
                  <th>Hạn dùng</th>
                  <th className="num">Còn</th>
                </tr>
              </thead>
              <tbody>
                {list.map((b) => {
                  const badge = expiryBadge(b.expiryDate, b.warnDays);
                  return (
                    <tr
                      key={b.batchId}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setOpen(false);
                        onOpenProduct(b.productId);
                      }}
                    >
                      <td>
                        {b.productName}
                        <div className="muted mono" style={{ fontSize: 12 }}>
                          {b.sku}
                        </div>
                      </td>
                      <td className="mono">{b.batchNo ?? '—'}</td>
                      <td className="nowrap">
                        {formatExpiry(b.expiryDate)} <Badge tone={badge.tone}>{badge.label}</Badge>
                      </td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {b.remaining} {b.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </Modal>
      )}
    </>
  );
}
