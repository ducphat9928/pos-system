/**
 * Khách hàng thân thiết — phần dùng chung main / renderer: cài đặt tích điểm, hạng thẻ, mã thẻ thành viên,
 * cách tính ưu đãi hạng + tiền đổi điểm (màn thanh toán hiển thị và main kiểm lại cùng một công thức).
 */
import type { Customer, ID, ISODateString, VND } from '@pos/shared-types';

export interface LoyaltyTier {
  name: string;
  /** Tổng chi tiêu (đơn đã thanh toán − tiền hoàn) từ mức này trở lên. */
  minSpent: VND;
  /** Ưu đãi % trên tạm tính, tự trừ khi chọn khách ở màn thanh toán (0 = không giảm). */
  discountPercent: number;
}

export interface LoyaltySettings {
  enabled: boolean;
  /** Khách trả mỗi `earnAmount` đồng được 1 điểm. */
  earnAmount: VND;
  /** 1 điểm đổi được bao nhiêu đồng. */
  pointValue: VND;
  /** Đổi tối thiểu bao nhiêu điểm mỗi lần. */
  minRedeem: number;
  /** Tiền đổi điểm tối đa bao nhiêu % số khách phải trả. */
  maxRedeemPercent: number;
  /** Hạng thẻ, tăng dần theo minSpent; hạng đầu tiên nên có minSpent = 0. */
  tiers: LoyaltyTier[];
}

export const LOYALTY_DEFAULTS: LoyaltySettings = {
  enabled: false,
  earnAmount: 10_000,
  pointValue: 500,
  minRedeem: 10,
  maxRedeemPercent: 50,
  tiers: [
    { name: 'Thành viên', minSpent: 0, discountPercent: 0 },
    { name: 'Bạc', minSpent: 2_000_000, discountPercent: 2 },
    { name: 'Vàng', minSpent: 5_000_000, discountPercent: 5 },
  ],
};

const MAX_TIERS = 6;
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** Kiểm tra + chuẩn hoá cài đặt (lỗi → ném Error tiếng Việt). Thiếu trường → mặc định. */
export function cleanLoyalty(raw: Partial<LoyaltySettings> | null | undefined): LoyaltySettings {
  const r = { ...LOYALTY_DEFAULTS, ...(raw ?? {}) };
  if (!isInt(r.earnAmount, 1_000, 10_000_000)) throw new Error('Số tiền để được 1 điểm phải từ 1.000đ đến 10.000.000đ');
  if (!isInt(r.pointValue, 1, 1_000_000)) throw new Error('Giá trị 1 điểm phải từ 1đ đến 1.000.000đ');
  if (!isInt(r.minRedeem, 1, 1_000_000)) throw new Error('Số điểm đổi tối thiểu phải từ 1');
  if (!isInt(r.maxRedeemPercent, 1, 100)) throw new Error('Đổi điểm tối đa phải từ 1% đến 100% đơn');
  if (!Array.isArray(r.tiers) || r.tiers.length > MAX_TIERS) throw new Error(`Tối đa ${MAX_TIERS} hạng thẻ`);
  const tiers = r.tiers
    .map((t) => ({ name: String(t?.name ?? '').trim().slice(0, 30), minSpent: t?.minSpent, discountPercent: t?.discountPercent }))
    .sort((a, b) => (a.minSpent as number) - (b.minSpent as number));
  tiers.forEach((t, i) => {
    if (!t.name) throw new Error('Nhập tên hạng thẻ');
    if (!isInt(t.minSpent, 0, 100_000_000_000)) throw new Error(`Hạng "${t.name}": mức chi tiêu không hợp lệ`);
    if (!isInt(t.discountPercent, 0, 50)) throw new Error(`Hạng "${t.name}": ưu đãi phải từ 0% đến 50%`);
    if (i > 0 && t.minSpent === tiers[i - 1]!.minSpent) throw new Error('Hai hạng thẻ trùng mức chi tiêu');
  });
  return {
    enabled: r.enabled === true,
    earnAmount: r.earnAmount,
    pointValue: r.pointValue,
    minRedeem: r.minRedeem,
    maxRedeemPercent: r.maxRedeemPercent,
    tiers: tiers as LoyaltyTier[],
  };
}

/** Hạng hiện tại + hạng kế tiếp theo tổng chi tiêu. */
export function tierOf(spent: VND, tiers: LoyaltyTier[]): { tier: LoyaltyTier | null; next: { name: string; remaining: VND } | null } {
  let tier: LoyaltyTier | null = null;
  let next: { name: string; remaining: VND } | null = null;
  for (const t of tiers) {
    if (spent >= t.minSpent) tier = t;
    else if (!next) next = { name: t.name, remaining: t.minSpent - spent };
  }
  return { tier, next };
}

/** Số điểm được cộng cho số tiền khách trả. */
export const pointsFor = (paid: VND, s: LoyaltySettings): number => (s.enabled && paid > 0 ? Math.floor(paid / s.earnAmount) : 0);

/**
 * Ưu đãi hạng + tiền đổi điểm của một đơn.
 * - Ưu đãi hạng = % trên tạm tính.
 * - Đổi điểm tính trên phần còn phải trả sau giảm giá; tối đa maxRedeemPercent % và không quá số điểm đang có.
 */
export function loyaltyQuote(
  subtotal: VND,
  manualDiscount: VND,
  member: { points: number; tier: LoyaltyTier | null } | null,
  s: LoyaltySettings,
  redeemPoints: number,
): { tierDiscount: VND; payable: VND; maxPoints: number; redeemPoints: number; redeemAmount: VND } {
  const on = s.enabled && !!member;
  const tierDiscount = on && member!.tier?.discountPercent ? Math.min(Math.round((subtotal * member!.tier.discountPercent) / 100), subtotal) : 0;
  const payable = Math.max(0, subtotal - tierDiscount - manualDiscount);
  const byPercent = Math.floor((payable * s.maxRedeemPercent) / 100 / s.pointValue);
  const maxPoints = on ? Math.max(0, Math.min(member!.points, byPercent)) : 0;
  const points = maxPoints >= s.minRedeem ? Math.min(Math.max(0, Math.floor(redeemPoints)), maxPoints) : 0;
  return { tierDiscount, payable, maxPoints: maxPoints >= s.minRedeem ? maxPoints : 0, redeemPoints: points, redeemAmount: points * s.pointValue };
}

/** cyrb53 — băm 53 bit đơn giản, chạy được cả ở Worker của app điện thoại (không cần node:crypto). */
function hash53(str: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Mã thẻ thành viên: TV + 10 chữ số, tính từ id khách → máy nào cũng ra cùng một mã. */
export function memberCodeOf(customerId: ID): string {
  return `TV${String(hash53(customerId) % 10_000_000_000).padStart(10, '0')}`;
}

export const MEMBER_CODE_RE = /^TV\d{10}$/;

/** "TV1234567890" → "TV 1234 5678 90" (in trên thẻ cho dễ đọc). */
export const formatMemberCode = (code: string) => code.replace(/^TV(\d{4})(\d{4})(\d{2})$/, 'TV $1 $2 $3');

export interface MemberSummary {
  customer: Customer;
  memberCode: string;
  /** Điểm đang có. */
  points: number;
  /** Tổng chi tiêu: đơn đã thanh toán − tiền hoàn. */
  totalSpent: VND;
  orderCount: number;
  lastVisitAt: ISODateString | null;
  tier: LoyaltyTier | null;
  nextTier: { name: string; remaining: VND } | null;
}

export type PointEntryType = 'earn' | 'redeem' | 'cancel' | 'return' | 'adjust';

export const POINT_TYPE_LABEL: Record<PointEntryType, string> = {
  earn: 'Tích điểm',
  redeem: 'Đổi điểm',
  cancel: 'Hoàn điểm (huỷ đơn)',
  return: 'Trừ điểm (trả hàng)',
  adjust: 'Điều chỉnh',
};

export interface PointEntry {
  id: ID;
  createdAt: ISODateString;
  type: PointEntryType;
  points: number;
  /** Số tiền đã trừ khi đổi điểm. */
  amount: VND;
  orderId: ID | null;
  orderCode: string | null;
  note: string | null;
}

/** Điểm của một đơn (hiện ở hoá đơn / màn thành công). */
export interface OrderLoyalty {
  earned: number;
  redeemed: number;
  redeemAmount: VND;
  /** Điểm khách đang có sau đơn này. */
  balance: number;
}

export interface MemberQuery {
  search?: string;
  sort?: 'recent' | 'points' | 'spent' | 'name';
  limit?: number;
}
