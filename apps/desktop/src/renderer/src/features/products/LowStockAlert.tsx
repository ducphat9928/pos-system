import { useEffect, useState } from 'react';
import type { LowStockItem } from '@shared/ipc';
import { Alert, Badge, Button, Modal, TableWrap } from '@pos/ui';

/** Ước còn đủ bán bao lâu theo tốc độ 30 ngày qua. */
function daysLeftLabel(x: LowStockItem): string {
  if (x.stockQty <= 0) return 'Hết hàng';
  if (x.daysLeft === null) return 'Chưa bán được trong 30 ngày';
  if (x.daysLeft < 1) return 'Hết trong hôm nay';
  return `~${x.daysLeft} ngày`;
}

/**
 * Cảnh báo nhập hàng: sản phẩm có tồn ≤ mức "Cảnh báo khi tồn ≤" — chỉ hiện khi có.
 * Danh sách kèm số bán 30 ngày và gợi ý số lượng nhập; bấm dòng để mở nhập kho.
 */
export function LowStockAlert({ reloadKey, onOpenProduct }: { reloadKey: unknown; onOpenProduct: (productId: string) => void }) {
  const [list, setList] = useState<LowStockItem[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void window.pos.stock.lowStock().then(setList);
  }, [reloadKey]);

  if (list.length === 0) return null;
  const out = list.filter((x) => x.stockQty <= 0).length;

  return (
    <>
      <Alert tone={out ? 'danger' : 'warning'} className="mb ui-alert--center">
        <span className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>
            {out > 0 && <b>{out} sản phẩm đã hết hàng. </b>}
            {list.length - out > 0 && `${list.length - out} sản phẩm sắp hết — nên nhập thêm.`}
          </span>
          <Button size="sm" onClick={() => setOpen(true)}>
            Danh sách cần nhập
          </Button>
        </span>
      </Alert>
      {open && (
        <Modal title="Hàng cần nhập thêm" size="lg" onClose={() => setOpen(false)}>
          <p className="muted" style={{ marginTop: 0 }}>
            Mức cảnh báo đặt ở ô "Cảnh báo khi tồn ≤" của từng sản phẩm. Gợi ý nhập = đủ bán 14 ngày theo tốc độ 30 ngày qua. Bấm một dòng để nhập kho.
          </p>
          <TableWrap maxHeight={420}>
            <table className="ui-table ui-table--compact">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th className="num">Tồn / Mức cảnh báo</th>
                  <th className="num">Bán 30 ngày</th>
                  <th>Còn đủ bán</th>
                  <th className="num">Gợi ý nhập</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => (
                  <tr
                    key={x.productId}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setOpen(false);
                      onOpenProduct(x.productId);
                    }}
                  >
                    <td>
                      {x.productName}
                      <div className="muted mono" style={{ fontSize: 12 }}>
                        {x.sku}
                      </div>
                    </td>
                    <td className="num nowrap">
                      <Badge tone={x.stockQty <= 0 ? 'danger' : 'warning'}>{x.stockQty}</Badge>
                      <span className="muted"> / {x.minStockQty} {x.unit}</span>
                    </td>
                    <td className="num">{x.sold30d}</td>
                    <td className="nowrap">{daysLeftLabel(x)}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {x.suggestedQty} {x.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Modal>
      )}
    </>
  );
}
