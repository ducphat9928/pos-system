import type { ReactNode } from 'react';
import { TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { periodLabel, type UsageGroup, type UsagePoint } from '@/lib/bank-usage';

/** Bảng số lượt từng kỳ (mới trước) kèm thanh so sánh; cột phí tuỳ chọn (thẻ trong trang shop). */
export function UsageTable<P extends UsagePoint>({
  points,
  group,
  fee,
  maxHeight,
}: {
  points: P[];
  group: UsageGroup;
  fee?: { label: string; render: (p: P) => ReactNode };
  maxHeight?: number;
}) {
  const max = Math.max(1, ...points.map((p) => p.uses));
  return (
    <TableWrap maxHeight={maxHeight}>
      <table className="ui-table">
        <thead>
          <tr>
            <th>{group === 'day' ? 'Ngày' : group === 'week' ? 'Tuần' : 'Tháng'}</th>
            <th style={{ textAlign: 'right' }}>Số lượt</th>
            <th style={{ width: '30%' }} aria-hidden />
            <th style={{ textAlign: 'right' }}>Tiền vào</th>
            {fee && <th style={{ textAlign: 'right' }}>{fee.label}</th>}
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.period}>
              <td className="nowrap">{periodLabel(p.period, group)}</td>
              <td style={{ textAlign: 'right', fontWeight: 600 }} className={p.uses ? undefined : 'muted'}>
                {p.uses.toLocaleString('vi-VN')}
              </td>
              <td aria-hidden>
                <div style={{ height: 8, borderRadius: 4, background: 'var(--primary)', opacity: p.uses ? 0.85 : 0, width: `${(p.uses / max) * 100}%` }} />
              </td>
              <td style={{ textAlign: 'right' }} className={p.amount ? undefined : 'muted'}>
                {formatVnd(p.amount)}đ
              </td>
              {fee && <td style={{ textAlign: 'right' }}>{fee.render(p)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
