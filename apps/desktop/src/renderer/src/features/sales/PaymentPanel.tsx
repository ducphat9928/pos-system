import { Banknote, QrCode, Settings } from 'lucide-react';
import { formatVnd } from '@pos/ui';
import { Alert, Button, cx, MoneyInput, Segmented } from '@pos/ui';

export type PayMethod = 'cash' | 'vietqr';

interface Props {
  itemCount: number;
  subtotal: number;
  orderDiscount: number;
  onOrderDiscountChange: (v: number) => void;
  method: PayMethod;
  onMethodChange: (m: PayMethod) => void;
  /** Đã cài tài khoản ngân hàng chưa (bắt buộc cho VietQR). */
  bankReady: boolean;
  onOpenSettings: () => void;
  received: number;
  onReceivedChange: (v: number) => void;
  /** Lỗi tiền khách đưa (báo khi bấm Thanh toán, không khoá nút). */
  receivedError?: string | null;
  paying: boolean;
  disabled: boolean;
  onPay: () => void;
  /** Tiền cọc đặt chỗ — trừ vào số khách phải đưa khi trả tiền mặt. */
  prepaid?: number;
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
  method,
  onMethodChange,
  bankReady,
  onOpenSettings,
  received,
  onReceivedChange,
  receivedError,
  paying,
  disabled,
  onPay,
  prepaid = 0,
}: Props) {
  const discount = Math.min(orderDiscount, subtotal);
  const total = subtotal - discount;
  // Trả tiền mặt: trừ cọc (cọc lớn hơn tổng đơn → khách đưa 0, phần dư trả lại ở "Tiền thừa")
  const deposit = method === 'cash' ? prepaid : 0;
  const due = Math.max(0, total - deposit);
  const paidWith = received || due;
  const change = paidWith + deposit - total;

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
        {deposit > 0 && (
          <div className="pay-row">
            <span className="muted">Đã đặt cọc</span>
            <span>−{formatVnd(deposit)}</span>
          </div>
        )}
      </div>

      <div className="pay-total">
        <span>Khách cần trả</span>
        <strong>{formatVnd(method === 'cash' ? due : total)} ₫</strong>
      </div>

      <Segmented
        value={method}
        onChange={onMethodChange}
        items={[
          {
            id: 'cash',
            label: (
              <>
                <Banknote size={17} /> Tiền mặt
              </>
            ),
          },
          {
            id: 'vietqr',
            label: (
              <>
                <QrCode size={17} /> Chuyển khoản
              </>
            ),
          },
        ]}
      />

      {method === 'cash' ? (
        <div className="pay-rows">
          <div className="pay-row">
            <span className="muted">Khách đưa</span>
            <div style={{ width: 150 }}>
              <MoneyInput size="sm" value={received} onChange={onReceivedChange} placeholder={formatVnd(due)} invalid={!!receivedError} />
            </div>
          </div>
          {receivedError && (
            <span className="ui-field__error" style={{ textAlign: 'right' }}>
              {receivedError}
            </span>
          )}
          <div className="cash-chips">
            {cashSuggestions(due).map((v) => (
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
      ) : bankReady ? (
        <p className="muted" style={{ fontSize: 13 }}>
          Mã VietQR có sẵn số tiền và nội dung là mã đơn. Khách quét bằng bất kỳ app ngân hàng nào.
        </p>
      ) : (
        <Alert tone="warning">
          Chưa cài tài khoản nhận chuyển khoản.{' '}
          <Button size="sm" variant="ghost" icon={Settings} onClick={onOpenSettings}>
            Mở Cài đặt
          </Button>
        </Alert>
      )}

      <Button
        variant="primary"
        size="lg"
        block
        icon={method === 'cash' ? Banknote : QrCode}
        shortcut="F9"
        loading={paying}
        disabled={disabled || (method === 'vietqr' && (!bankReady || total <= 0))}
        onClick={onPay}
      >
        {method === 'cash' ? 'Thanh toán tiền mặt' : 'Tạo mã QR'}
      </Button>
    </div>
  );
}
