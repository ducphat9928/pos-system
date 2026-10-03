import type { ShopSettings } from '@shared/ipc';
import { findBank } from '@pos/shared-types';
import { sanitizeDescription, validateVietQr } from '@pos/shared-types';
import { getDb } from '../db/database';

const KEY = 'shop_settings';

const DEFAULTS: ShopSettings = {
  shopName: '',
  phone: '',
  address: '',
  bankBin: '',
  bankAccountNo: '',
  bankAccountName: '',
  receiptFooter: 'Cảm ơn quý khách!',
};

/** Thông tin cửa hàng lưu dạng JSON trong bảng settings (không cần migration khi thêm trường). */
export function getSettings(): ShopSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<ShopSettings>) : {}) };
}

export function updateSettings(input: ShopSettings): ShopSettings {
  const s: ShopSettings = {
    shopName: input.shopName.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    bankBin: input.bankBin.trim(),
    bankAccountNo: input.bankAccountNo.replace(/\s/g, ''),
    // Tên chủ TK trên app ngân hàng luôn IN HOA không dấu.
    bankAccountName: sanitizeDescription(input.bankAccountName).toUpperCase().slice(0, 50),
    receiptFooter: input.receiptFooter.trim(),
  };
  if (s.bankBin || s.bankAccountNo) {
    if (s.bankBin && !findBank(s.bankBin)) throw new Error('Ngân hàng không hợp lệ');
    const err = validateVietQr({ bankBin: s.bankBin, accountNo: s.bankAccountNo });
    if (err) throw new Error(err);
  }
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(s));
  return s;
}
