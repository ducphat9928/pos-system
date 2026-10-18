import type { ShopSettings } from '@shared/ipc';
import { findBank, normalizePhone, phoneError } from '@pos/shared-types';
import { sanitizeDescription, validateVietQr } from '@pos/shared-types';
import { getDb, nowIso } from '../db/database';
import { cleanLoyalty, LOYALTY_DEFAULTS } from '@shared/loyalty';

const KEY = 'shop_settings';
/** Mốc sửa thông tin cửa hàng + cờ chờ gửi lên cloud (dùng chung giữa các máy của shop — bước M3b). */
const UPDATED_KEY = 'shop_settings_updated_at';
const DIRTY_KEY = 'shop_settings_dirty';

function put(key: string, value: string): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

const QUICK_NOTE_MAX = 40;
const QUICK_NOTES_LIMIT = 30;

/** Bỏ trống / trùng (không phân biệt hoa thường), cắt độ dài; dấu phẩy dùng để ngăn cách ghi chú nên bỏ đi. */
function cleanQuickNotes(list: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of list ?? []) {
    const q = raw.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, QUICK_NOTE_MAX);
    if (q && !out.some((x) => x.toLowerCase() === q.toLowerCase())) out.push(q);
  }
  return out.slice(0, QUICK_NOTES_LIMIT);
}

const DEFAULTS: ShopSettings = {
  shopName: '',
  phone: '',
  address: '',
  bankBin: '',
  bankAccountNo: '',
  bankAccountName: '',
  receiptFooter: 'Cảm ơn quý khách!',
  wifiName: '',
  wifiPassword: '',
  expiryWarnDays: 30,
  quickNotes: [],
  hiddenNav: [],
  loyalty: LOYALTY_DEFAULTS,
};

/** Thông tin cửa hàng lưu dạng JSON trong bảng settings (không cần migration khi thêm trường). */
export function getSettings(): ShopSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  const s = { ...DEFAULTS, ...(row ? (JSON.parse(row.value) as Partial<ShopSettings>) : {}) };
  // Bản cũ / máy khác thiếu trường mới → bù mặc định
  return { ...s, loyalty: { ...LOYALTY_DEFAULTS, ...s.loyalty } };
}

export function updateSettings(input: ShopSettings): ShopSettings {
  const s: ShopSettings = {
    shopName: input.shopName.trim(),
    // SĐT in trên bill: chỉ chữ số (bỏ dấu cách . - ( ), +84 → 0)
    phone: input.phone.trim() ? normalizePhone(input.phone) : '',
    address: input.address.trim(),
    bankBin: input.bankBin.trim(),
    bankAccountNo: input.bankAccountNo.replace(/\s/g, ''),
    // Tên chủ TK trên app ngân hàng luôn IN HOA không dấu.
    bankAccountName: sanitizeDescription(input.bankAccountName).toUpperCase().slice(0, 50),
    receiptFooter: input.receiptFooter.trim(),
    // Mật khẩu wifi giữ nguyên hoa / thường, chỉ bỏ khoảng trắng hai đầu
    wifiName: (input.wifiName ?? '').trim().slice(0, 64),
    wifiPassword: (input.wifiPassword ?? '').trim().slice(0, 64),
    expiryWarnDays: input.expiryWarnDays ?? DEFAULTS.expiryWarnDays,
    quickNotes: cleanQuickNotes(input.quickNotes),
    hiddenNav: [...new Set((input.hiddenNav ?? []).filter((id) => /^[a-z]{1,30}$/.test(id)))].slice(0, 30),
    loyalty: cleanLoyalty(input.loyalty),
  };
  if (!Number.isInteger(s.expiryWarnDays) || s.expiryWarnDays < 1 || s.expiryWarnDays > 365) {
    throw new Error('Số ngày cảnh báo hạn dùng phải từ 1 đến 365');
  }
  const phoneErr = phoneError(input.phone);
  if (phoneErr) throw new Error(phoneErr);
  if (s.bankBin || s.bankAccountNo) {
    if (s.bankBin && !findBank(s.bankBin)) throw new Error('Ngân hàng không hợp lệ');
    const err = validateVietQr({ bankBin: s.bankBin, accountNo: s.bankAccountNo });
    if (err) throw new Error(err);
  }
  put(KEY, JSON.stringify(s));
  put(UPDATED_KEY, nowIso());
  put(DIRTY_KEY, '1');
  return s;
}

/** Đồng bộ: bản trên máy chưa gửi lên cloud (null = không có gì để gửi). */
export function pendingShopSettings(): { data: ShopSettings; updatedAt: string } | null {
  const row = (k: string) => (getDb().prepare('SELECT value FROM settings WHERE key = ?').get(k) as { value: string } | undefined)?.value;
  const updatedAt = row(UPDATED_KEY);
  return row(DIRTY_KEY) === '1' && updatedAt ? { data: getSettings(), updatedAt } : null;
}

/** Đã gửi xong bản có mốc `updatedAt` — chỉ xoá cờ nếu không bị sửa thêm trong lúc gửi. */
export function markShopSettingsSent(updatedAt: string): void {
  getDb().prepare(`UPDATE settings SET value = '0' WHERE key = ? AND (SELECT value FROM settings WHERE key = ?) = ?`).run(DIRTY_KEY, UPDATED_KEY, updatedAt);
}

/** Bản từ cloud (máy khác sửa) mới hơn bản trên máy → ghi đè, không đánh dấu chờ gửi. */
export function applyRemoteShopSettings(data: ShopSettings, updatedAt: string): boolean {
  const local = (getDb().prepare('SELECT value FROM settings WHERE key = ?').get(UPDATED_KEY) as { value: string } | undefined)?.value;
  if (local && local >= updatedAt) return false;
  put(KEY, JSON.stringify({ ...DEFAULTS, ...data }));
  put(UPDATED_KEY, updatedAt);
  put(DIRTY_KEY, '0');
  return true;
}
