import { useEffect, useState } from 'react';
import type { Customer } from '@pos/shared-types';
import { loyaltyQuote, pointsFor, type LoyaltySettings, type MemberSummary } from '@shared/loyalty';
import { useShopSettings } from '../../hooks/useShopSettings';

export interface LoyaltyView {
  settings: LoyaltySettings;
  member: MemberSummary;
  quote: ReturnType<typeof loyaltyQuote>;
  /** Điểm đơn này sẽ được cộng (trên số khách thực trả). */
  earnPoints: number;
}

/**
 * Điểm + hạng của khách đang chọn ở màn thanh toán, và số tiền giảm theo hạng / đổi điểm.
 * Gửi lên máy: discount = giảm tay + ưu đãi hạng (`discount`), redeemPoints = số điểm đổi — main kiểm lại cùng công thức.
 */
export function useLoyalty(customer: Customer | null, subtotal: number, manualDiscount: number) {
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
  const quote = on ? loyaltyQuote(subtotal, manualDiscount, member, loyalty, redeemPoints) : null;
  // Giảm tay không vượt phần còn lại sau ưu đãi hạng
  const manual = Math.min(manualDiscount, subtotal - (quote?.tierDiscount ?? 0));
  const discount = manual + (quote?.tierDiscount ?? 0);
  const total = subtotal - discount - (quote?.redeemAmount ?? 0);
  const view: LoyaltyView | null = on ? { settings: loyalty, member, quote: quote!, earnPoints: pointsFor(total, loyalty) } : null;
  return {
    view,
    member: on ? member : null,
    /** Giảm tay + ưu đãi hạng (chưa gồm đổi điểm) — gửi vào `discount` khi thanh toán. */
    discount,
    /** Số điểm đổi đã kẹp theo giới hạn — gửi vào `redeemPoints`. */
    redeemPoints: quote?.redeemPoints ?? 0,
    /** Khách cần trả sau mọi khoản giảm. */
    total,
    /** Số điểm thu ngân đang gõ (chưa kẹp) — cho ô nhập. */
    redeemInput: redeemPoints,
    setRedeemPoints,
  };
}
