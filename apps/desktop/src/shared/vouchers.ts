/**
 * Voucher / mã giảm giá — phần dùng chung main / renderer: kiểu dữ liệu + cách tính số tiền giảm
 * (màn thanh toán hiển thị, main kiểm lại cùng công thức).
 */
import type { ID, ISODateString, VND } from '@pos/shared-types';

export type VoucherKind = 'amount' | 'percent';

export interface VoucherInput {
  /** Bỏ trống khi phát hành nhiều mã → tự sinh. Chữ in hoa, số, dấu gạch. */
  code: string;
  /** Tên chương trình in trên phiếu, vd "Khai trương giảm 20%". */
  name: string;
  kind: VoucherKind;
  /** Số tiền (amount) hoặc % (percent). */
  value: number;
  /** Giảm tối đa (chỉ với %); 0 = không giới hạn. */
  maxDiscount: VND;
  /** Đơn từ bao nhiêu (tạm tính); 0 = mọi đơn. */
  minOrder: VND;
  /** YYYY-MM-DD, null = dùng ngay / không hết hạn. */
  startsOn: string | null;
  endsOn: string | null;
  /** Số lượt dùng tối đa; 0 = không giới hạn. */
  usageLimit: number;
  /** Chỉ khách này dùng được (voucher tặng riêng). */
  customerId: ID | null;
  isActive: boolean;
  note?: string | null;
}

/** Phát hành hàng loạt: N mã dùng một lần (tiền tố + ký tự ngẫu nhiên), hoặc một mã cho mỗi khách. */
export interface VoucherIssueInput extends Omit<VoucherInput, 'code' | 'customerId'> {
  mode: 'single' | 'many' | 'customers';
  /** mode single: mã chung (vd KHAITRUONG). */
  code?: string;
  /** mode many: số mã cần sinh. */
  count?: number;
  /** mode many / customers: tiền tố mã, vd "TET". */
  prefix?: string;
  /** mode customers: mỗi khách một mã chỉ khách đó dùng. */
  customerIds?: ID[];
}

export type VoucherStatus = 'active' | 'scheduled' | 'expired' | 'used_up' | 'disabled';

export const VOUCHER_STATUS_LABEL: Record<VoucherStatus, string> = {
  active: 'Đang dùng được',
  scheduled: 'Chưa tới ngày',
  expired: 'Hết hạn',
  used_up: 'Đã dùng hết',
  disabled: 'Đã tắt',
};

export interface Voucher extends VoucherInput {
  id: ID;
  createdAt: ISODateString;
  /** Đợt phát hành (các mã sinh cùng lúc). */
  batch: string | null;
  usedCount: number;
  status: VoucherStatus;
  customerName: string | null;
  customerPhone: string | null;
}

export interface VoucherQuery {
  search?: string;
  status?: VoucherStatus | 'all';
  batch?: string;
  customerId?: ID;
  limit?: number;
}

/** Voucher của một đơn (hoá đơn, chi tiết đơn). */
export interface OrderVoucher {
  code: string;
  name: string;
  amount: VND;
}

/** Ngày YYYY-MM-DD theo giờ máy. */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Trạng thái theo ngày hôm nay + số lượt đã dùng. */
export function voucherStatus(v: Pick<Voucher, 'isActive' | 'startsOn' | 'endsOn' | 'usageLimit' | 'usedCount'>, today = localDay()): VoucherStatus {
  if (!v.isActive) return 'disabled';
  if (v.usageLimit > 0 && v.usedCount >= v.usageLimit) return 'used_up';
  if (v.endsOn && v.endsOn < today) return 'expired';
  if (v.startsOn && v.startsOn > today) return 'scheduled';
  return 'active';
}

/**
 * Số tiền voucher giảm. subtotal = tạm tính (so với đơn tối thiểu), payable = còn phải trả sau giảm tay + ưu đãi hạng.
 * Không vượt payable.
 */
export function voucherDiscount(v: Pick<VoucherInput, 'kind' | 'value' | 'maxDiscount' | 'minOrder'>, subtotal: VND, payable: VND): VND {
  if (payable <= 0 || subtotal < v.minOrder) return 0;
  const raw = v.kind === 'percent' ? Math.round((payable * v.value) / 100) : v.value;
  const capped = v.kind === 'percent' && v.maxDiscount > 0 ? Math.min(raw, v.maxDiscount) : raw;
  return Math.max(0, Math.min(capped, payable));
}

/** "Giảm 20% (tối đa 50.000đ) · đơn từ 200.000đ" */
export function voucherLabel(v: Pick<VoucherInput, 'kind' | 'value' | 'maxDiscount' | 'minOrder'>): string {
  const vnd = (n: number) => `${new Intl.NumberFormat('vi-VN').format(n)}đ`;
  const main = v.kind === 'percent' ? `Giảm ${v.value}%${v.maxDiscount > 0 ? ` (tối đa ${vnd(v.maxDiscount)})` : ''}` : `Giảm ${vnd(v.value)}`;
  return v.minOrder > 0 ? `${main} · đơn từ ${vnd(v.minOrder)}` : main;
}

/** Chuẩn hoá mã khách gõ / quét: bỏ dấu tiếng Việt, in hoa, bỏ khoảng trắng ("tết" → "TET"). */
export const normalizeVoucherCode = (code: string) =>
  code
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .replace(/\s/g, '')
    .toUpperCase();

export const VOUCHER_CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,23}$/;
