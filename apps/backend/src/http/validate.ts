/**
 * Kiểu dữ liệu nhập dùng chung (zod): tách rõ trường SỐ khỏi trường CHỮ — chặn ở máy chủ, không chỉ dựa vào ô nhập trên giao diện.
 * - phone / optionalPhone: người dùng nhập (Admin, cổng chủ shop…) → có chữ cái thì 400; bỏ dấu cách . - ( ), +84 → 0.
 * - loosePhone / looseAccountNo: dữ liệu máy bán hàng tự gửi (đồng bộ, màn hình khách) → chỉ chuẩn hoá, không báo lỗi,
 *   để máy còn lưu dạng cũ ("0912 345 678") không bị kẹt đồng bộ.
 */
import { z } from 'zod';
import { normalizePhone, phoneError } from '@pos/shared-types';

/** SĐT bắt buộc. */
export const phone = z
  .string()
  .trim()
  .max(30)
  .superRefine((s, ctx) => {
    const err = s ? phoneError(s) : 'Nhập số điện thoại';
    if (err) ctx.addIssue({ code: 'custom', message: err });
  })
  .transform(normalizePhone);

/** SĐT không bắt buộc: chuỗi rỗng / null / không gửi → null. */
export const optionalPhone = z
  .string()
  .trim()
  .max(30)
  .superRefine((s, ctx) => {
    const err = phoneError(s);
    if (err) ctx.addIssue({ code: 'custom', message: err });
  })
  .transform((s) => (s ? normalizePhone(s) : null))
  .nullish();

/** SĐT từ máy bán hàng: chuẩn hoá, không báo lỗi. */
export const loosePhone = (max = 40) =>
  z
    .string()
    .max(max)
    .transform((s) => (s.trim() ? normalizePhone(s).slice(0, 16) : ''));

/**
 * Số tài khoản ngân hàng từ máy bán hàng: bỏ dấu cách / ký tự lạ, GIỮ chữ cái — VietQR cho phép tài khoản có chữ
 * (tài khoản ảo / định danh của vài ngân hàng, xem validateVietQr). Không ép thành số: bỏ chữ là QR trỏ sai tài khoản.
 */
export const looseAccountNo = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => s.replace(/[^0-9A-Za-z]/g, '').slice(0, max));
