import { useEffect, useState } from 'react';
import { Card, formatVnd, Input, Stat } from '@pos/ui';
import type { DayReport } from '@shared/ipc';
import { pos } from '../api';
import { useShopType } from '../../../desktop/src/renderer/src/hooks/useLicense';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Báo cáo trong ngày (cùng hàm reports.day của desktop): doanh thu, lãi, hàng đã bán. Thu ngân không thấy giá vốn / lãi. */
export function ReportScreen({ isOwner }: { isOwner: boolean }) {
  const { itemLabel } = useShopType();
  const [date, setDate] = useState(todayStr);
  const [r, setR] = useState<DayReport | null>(null);

  useEffect(() => {
    setR(null);
    void pos.reports.day(date).then(setR);
  }, [date]);

  return (
    <div className="m-page">
      <div className="m-toolbar">
        <h2>Báo cáo ngày</h2>
        <Input type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      {!r ? (
        <p className="m-muted">Đang tải…</p>
      ) : (
        <>
          <div className="m-stats m-stats--2">
            <Stat label="Doanh thu" value={formatVnd(r.revenue)} hint={r.refunds > 0 ? `đã trừ hoàn ${formatVnd(r.refunds)}` : undefined} />
            <Stat label="Số đơn" value={r.orderCount} />
            {isOwner && <Stat label="Lãi gộp" value={formatVnd(r.profit)} />}
            {isOwner && <Stat label="Giá vốn" value={formatVnd(r.cost)} />}
          </div>
          <Card title="Hàng đã bán" flush>
            {r.items.length === 0 ? (
              <p className="m-muted m-pad">Chưa bán {itemLabel} nào.</p>
            ) : (
              <div className="m-list m-list--flat">
                {r.items.map((i) => (
                  <div key={i.productId} className="m-list__row">
                    <div className="m-list__main">
                      <span>{i.name}</span>
                      <span className="m-muted m-small">SL {i.qty}</span>
                    </div>
                    <div className="m-list__side">
                      <b>{formatVnd(i.revenue)}</b>
                      {isOwner && <span className="m-muted m-small">lãi {formatVnd(i.profit)}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
