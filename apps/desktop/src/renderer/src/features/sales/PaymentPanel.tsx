import { Banknote } from 'lucide-react';
import { formatVnd } from '../../lib/money';
import { Button, cx, MoneyInput } from '../../ui';

interface Props {
  itemCount: number;
  subtotal: number;
  orderDiscount: number;
  onOrderDiscountChange: (v: number) => void;
  received: number;
  onReceivedChange: (v: number) => void;
  paying: boolean;
  disabled: boolean;
  onPay: () => void;
}

/** Gợi ý tiền khách đưa: đúng tiền, rồi làm tròn lên 50k / 100k / 500k / 1tr. */
function cashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const ups = [50_000, 100_000, 500_000, 1_000_000].map((step) => Math.ceil(total / step) * step);
  return [...new Set([total, ...ups])].slice(0, 4);
}

export function PaymentPanel({
  itemCount,
  subtotal,
  orderDiscount,
  onOrderDiscountChange,
  received,
  onReceivedChange,
  paying,
  disabled,
  onPay,
}: Props) {
  const discount = Math.min(orderDiscount, subtotal);
  const total = subtotal - discount;
  const paidWith = received || total;
  const change = paidWith - total;

  return (
    <div className="pay-panel">
      <div className="pay-rows">
        <div className="pay-row">
          <span className="muted">Tạm tính · {itemCount} sản phẩm</span>
          <span>{formatVnd(subtotal)}</span>
        </div>
        <div className="pay-row">
          <span className="muted">Giảm giá đơn</span>
          <div style={{ width: 150 }}>
            <MoneyInput size="sm" value={orderDiscount} onChange={onOrderDiscountChange} invalid={orderDiscount > subtotal} />
          </div>
        </div>
      </div>

      <div className="pay-total">
        <span>Khách cần trả</span>
        <strong>{formatVnd(total)} ₫</strong>
      </div>

      <div className="pay-rows">
        <div className="pay-row">
          <span className="muted">Khách đưa</span>
          <div style={{ width: 150 }}>
            <MoneyInput size="sm" value={received} onChange={onReceivedChange} placeholder={formatVnd(total)} />
          </div>
        </div>
        <div className="cash-chips">
          {cashSuggestions(total).map((v) => (
            <button key={v} type="button" className={cx('cash-chip', received === v && 'cash-chip--on')} onClick={() => onReceivedChange(v)}>
              {formatVnd(v)}
            </button>
          ))}
        </div>
        <div className="pay-row pay-row--change">
          <span>Tiền thừa trả khách</span>
          <span className={change < 0 ? 'text-danger' : ''}>{formatVnd(change)} ₫</span>
        </div>
      </div>

      <Button variant="primary" size="lg" block icon={Banknote} shortcut="F9" loading={paying} disabled={disabled || change < 0} onClick={onPay}>
        Thanh toán tiền mặt
      </Button>
    </div>
  );
}
