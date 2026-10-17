import { useState } from 'react';
import { Banknote, QrCode, Settings, Ticket, X } from 'lucide-react';
import { formatVnd } from '@pos/ui';
import { Alert, Button, cx, IconButton, Input, MoneyInput, NumberInput, Segmented } from '@pos/ui';
import type { AppliedVoucher, LoyaltyView } from './useLoyalty';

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
  /** Khách thân thiết đang chọn (shop bật tích điểm): ưu đãi hạng + đổi điểm. */
  loyalty?: LoyaltyView | null;
  /** Số điểm thu ngân gõ để đổi (chưa kẹp giới hạn). */
  redeemPoints?: number;
  onRedeemPointsChange?: (v: number) => void;
  /** Voucher đang áp + số tiền giảm (0 = đơn chưa đủ điều kiện). */
  voucher?: AppliedVoucher | null;
  /** Kiểm + áp mã; lỗi (hết hạn, hết lượt…) ném Error để hiện dưới ô. */
  onApplyVoucher?: (code: string) => Promise<void>;
  onRemoveVoucher?: () => void;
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
  loyalty,
  redeemPoints = 0,
  onRedeemPointsChange,
  voucher,
  onApplyVoucher,
  onRemoveVoucher,
}: Props) {
  const tierDiscount = loyalty?.quote.tierDiscount ?? 0;
  const redeemAmount = loyalty?.quote.redeemAmount ?? 0;
  const voucherAmount = voucher?.amount ?? 0;
  const discount = Math.min(orderDiscount, subtotal - tierDiscount);
  const total = subtotal - tierDiscount - discount - voucherAmount - redeemAmount;
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const apply = async () => {
    if (!code.trim() || !onApplyVoucher || applying) return;
    setApplying(true);
    try {
      await onApplyVoucher(code);
      setCode('');
      setCodeError(null);
    } catch (e) {
      setCodeError((e as Error).message);
    } finally {
      setApplying(false);
    }
  };
  const tier = loyalty?.member.tier;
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
        {tierDiscount > 0 && tier && (
          <div className="pay-row">
            <span className="muted">
              Ưu đãi hạng {tier.name} ({tier.discountPercent}%)
            </span>
            <span>−{formatVnd(tierDiscount)}</span>
          </div>
        )}
        <div className="pay-row">
          <span className="muted">Giảm giá đơn</span>
          <div style={{ width: 150 }}>
            <MoneyInput size="sm" value={orderDiscount} onChange={onOrderDiscountChange} invalid={orderDiscount > subtotal - tierDiscount} />
          </div>
        </div>
        {voucher ? (
          <div className="pay-row">
            <span className="muted pay-voucher" title={voucher.voucher.name}>
              <Ticket size={14} /> <span className="mono">{voucher.voucher.code}</span>
              {onRemoveVoucher && <IconButton size="sm" icon={X} label="Bỏ voucher" onClick={onRemoveVoucher} />}
            </span>
            {voucher.amount > 0 ? (
              <span>−{formatVnd(voucher.amount)}</span>
            ) : (
              <span className="text-danger pay-points__have">Đơn từ {formatVnd(voucher.voucher.minOrder)} ₫</span>
            )}
          </div>
        ) : (
          onApplyVoucher && (
            <>
              <div className="pay-row">
                <span className="muted">Mã giảm giá</span>
                <div className="pay-points" style={{ width: 150 }}>
                  <Input
                    size="sm"
                    className="mono"
                    value={code}
                    placeholder="Nhập / quét mã"
                    invalid={!!codeError}
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase());
                      setCodeError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void apply();
                      }
                    }}
                  />
                  <Button size="sm" variant="ghost" loading={applying} disabled={!code.trim()} onClick={() => void apply()}>
                    Áp
                  </Button>
                </div>
              </div>
              {codeError && (
                <span className="ui-field__error" style={{ textAlign: 'right' }}>
                  {codeError}
                </span>
              )}
            </>
          )
        )}
        {loyalty && loyalty.member.points > 0 && (
          <div className="pay-row">
            <span className="muted">
              Dùng điểm <span className="pay-points__have">(có {formatVnd(loyalty.member.points)})</span>
            </span>
            {loyalty.quote.maxPoints > 0 ? (
              <div className="pay-points">
                <div style={{ width: 84 }}>
                  <NumberInput size="sm" value={redeemPoints} max={loyalty.quote.maxPoints} onChange={(v) => onRedeemPointsChange?.(v)} aria-label="Số điểm đổi" />
                </div>
                <Button size="sm" variant="ghost" onClick={() => onRedeemPointsChange?.(loyalty.quote.maxPoints)}>
                  Tối đa
                </Button>
              </div>
            ) : (
              <span className="muted pay-points__have">Đổi từ {loyalty.settings.minRedeem} điểm</span>
            )}
          </div>
        )}
        {redeemAmount > 0 && loyalty && (
          <div className="pay-row">
            <span className="muted">Trừ {formatVnd(loyalty.quote.redeemPoints)} điểm</span>
            <span>−{formatVnd(redeemAmount)}</span>
          </div>
        )}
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
      {loyalty && loyalty.earnPoints > 0 && <div className="pay-earn">Đơn này được cộng +{formatVnd(loyalty.earnPoints)} điểm cho {loyalty.member.customer.name}</div>}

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
