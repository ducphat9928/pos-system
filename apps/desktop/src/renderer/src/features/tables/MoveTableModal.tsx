import type { TableView } from '@shared/ipc';
import { cx, formatVnd, Modal } from '@pos/ui';

interface Props {
  from: TableView;
  tables: TableView[];
  onClose: () => void;
  onMove: (to: TableView) => void;
}

/** Chọn bàn đích: bàn trống = chuyển, bàn đang phục vụ = gộp món. */
export function MoveTableModal({ from, tables, onClose, onMove }: Props) {
  const targets = tables.filter((t) => t.id !== from.id);
  return (
    <Modal title={`Chuyển / gộp ${from.name}`} subtitle="Bàn trống: chuyển cả đơn sang · Bàn đang có khách: gộp món vào đơn của bàn đó" onClose={onClose}>
      <div className="table-grid table-grid--compact">
        {targets.map((t) => {
          const locked = t.order?.status === 'pending_payment';
          return (
            <button
              key={t.id}
              type="button"
              disabled={locked}
              className={cx('table-card', t.order && 'table-card--busy', locked && 'table-card--pending')}
              onClick={() => onMove(t)}
            >
              <span className="table-card__name">{t.name}</span>
              {t.order ? (
                <span className="table-card__meta">{locked ? 'Chờ chuyển khoản' : `Gộp · ${formatVnd(t.order.total)} ₫`}</span>
              ) : (
                <span className="table-card__free">Trống</span>
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
