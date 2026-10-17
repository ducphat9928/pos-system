import { useEffect, useState } from 'react';
import type { Customer } from '@pos/shared-types';
import { loyaltyQuote, pointsFor, type LoyaltySettings, type MemberSummary } from '@shared/loyalty';
import { voucherDiscount, type Voucher } from '@shared/vouchers';
import { useShopSettings } from '../../hooks/useShopSettings';

export interface LoyaltyView {
  settings: LoyaltySettings;
  member: MemberSummary;
  quote: ReturnType<typeof loyaltyQuote>;
  /** Điểm đơn này sẽ được cộng (trên số khách thực trả). */
  earnPoints: number;
}

/** Voucher đang áp ở màn thanh toán + số tiền giảm (0 = chưa đủ điều kiện, không gửi lên). */
export interface AppliedVoucher {
  voucher: Voucher;
  amount: number;
}

/**
 * Các khoản giảm ở màn thanh toán theo thứ tự: ưu đãi hạng → giảm tay → voucher → đổi điểm.
 * Gửi lên máy: discount = giảm tay + ưu đãi hạng, voucherCode, redeemPoints — main kiểm lại cùng công thức.
 */
export function useLoyalty(customer: Customer | null, subtotal: number, manualDiscount: number, voucher: Voucher | null = null) {
  const { settings } = useShopSettings();
  const loyalty = settings?.loyalty;
  const [member, setMember] = useState<MemberSummary | null>(null);
  const [redeemPoints, setRedeemPoints] = useState(0);

  useEffect(() => {
    setRedeemPoints(0);
    if (!customer || !loyalty?.enabled) return setMember(null);
    let cancelled = false;
    void window.pos.customers.member(customer.id).then(
      (m) => !cancelled && setMember(m),
      () => !cancelled && setMember(null),
    );
    return () => {
      cancelled = true;
    };
  }, [customer, loyalty?.enabled]);

  const on = !!loyalty?.enabled && !!member && member.customer.id === customer?.id;
  const tierDiscount = on ? loyaltyQuote(subtotal, 0, member, loyalty, 0).tierDiscount : 0;
  // Giảm tay không vượt phần còn lại sau ưu đãi hạng
  const manual = Math.min(manualDiscount, subtotal - tierDiscount);
  const discount = manual + tierDiscount;
  const voucherAmount = voucher ? voucherDiscount(voucher, subtotal, subtotal - discount) : 0;
  const quote = on ? loyaltyQuote(subtotal, manual + voucherAmount, member, loyalty, redeemPoints) : null;
  const total = subtotal - discount - voucherAmount - (quote?.redeemAmount ?? 0);
  const view: LoyaltyView | null = on ? { settings: loyalty, member, quote: quote!, earnPoints: pointsFor(total, loyalty) } : null;
  return {
    view,
    member: on ? member : null,
    /** Giảm tay + ưu đãi hạng (chưa gồm voucher, đổi điểm) — gửi vào `discount` khi thanh toán. */
    discount,
    applied: voucher ? ({ voucher, amount: voucherAmount } satisfies AppliedVoucher) : null,
    /** Mã gửi lên khi thanh toán — chỉ khi voucher giảm được cho đơn này. */
    voucherCode: voucher && voucherAmount > 0 ? voucher.code : null,
    /** Số điểm đổi đã kẹp theo giới hạn — gửi vào `redeemPoints`. */
    redeemPoints: quote?.redeemPoints ?? 0,
    /** Khách cần trả sau mọi khoản giảm. */
    total,
    /** Số điểm thu ngân đang gõ (chưa kẹp) — cho ô nhập. */
    redeemInput: redeemPoints,
    setRedeemPoints,
  };
}
