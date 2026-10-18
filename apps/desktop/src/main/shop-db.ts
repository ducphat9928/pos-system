/**
 * Mỗi cửa hàng một file dữ liệu riêng trên máy: <userData>/pos-<tenantId>.sqlite.
 * Trước đây cả máy dùng chung pos.sqlite → đăng xuất shop A, đăng nhập shop B vẫn thấy sản phẩm của A,
 * và dữ liệu chưa đồng bộ của A bị đẩy lên cloud vào shop B.
 *
 * Logic chuyển cửa hàng ở shop-switch.ts (dùng chung với mobile); file này chỉ lo sổ shops.json trên đĩa.
 * Không import electron để chạy được test bằng node:test.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openShopFile, safeTenant } from './shop-switch';

export { bindShop, boundTenant, resetShopFile } from './shop-switch';

const REGISTRY_FILE = 'shops.json';
const LEGACY_FILE = 'pos.sqlite';

export interface ShopDb {
  dbPath: string;
  /** Sao lưu tự động của từng cửa hàng để riêng (pos.sqlite cũ vẫn dùng backups/). */
  backupDir: string;
}

/** Mở file dữ liệu của cửa hàng đang dùng trên máy (lúc khởi động app). */
export function openShopDatabase(dir: string): ShopDb {
  const registry = join(dir, REGISTRY_FILE);
  const active = openShopFile({
    read: () => (existsSync(registry) ? readFileSync(registry, 'utf8') : null),
    write: (json) => {
      writeFileSync(`${registry}.part`, json);
      renameSync(`${registry}.part`, registry);
    },
    legacy: LEGACY_FILE,
    fileFor: (tenantId) => `pos-${safeTenant(tenantId)}.sqlite`,
    path: (file) => join(dir, file),
  });
  const backupDir = active === LEGACY_FILE ? join(dir, 'backups') : join(dir, 'backups', active.replace(/\.sqlite$/, ''));
  return { dbPath: join(dir, active), backupDir };
}
