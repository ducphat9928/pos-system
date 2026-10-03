/**
 * Migration chỉ được THÊM vào cuối, không sửa migration đã phát hành
 * (máy ở cửa hàng đã chạy rồi sẽ không chạy lại). Số thứ tự lưu ở PRAGMA user_version.
 *
 * Quy ước cột đồng bộ (khớp SyncMeta ở @pos/shared-types):
 *   id, created_at, updated_at, deleted_at, version, device_id
 * cộng cột chỉ có ở local: dirty = 1 khi có thay đổi chưa đẩy lên backend.
 */
const SYNC_COLUMNS = `
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT,
  version     INTEGER NOT NULL DEFAULT 1,
  device_id   TEXT NOT NULL,
  dirty       INTEGER NOT NULL DEFAULT 1`;

export const MIGRATIONS: string[] = [
  // 1 — danh mục, sản phẩm, serial, xuất nhập kho, cài đặt
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE categories (${SYNC_COLUMNS},
    name        TEXT NOT NULL,
    parent_id   TEXT REFERENCES categories(id),
    sort_order  INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE products (${SYNC_COLUMNS},
    sku             TEXT NOT NULL,
    barcode         TEXT,
    name            TEXT NOT NULL,
    category_id     TEXT REFERENCES categories(id),
    brand           TEXT,
    unit            TEXT NOT NULL DEFAULT 'cái',
    cost_price      INTEGER NOT NULL DEFAULT 0,
    sale_price      INTEGER NOT NULL DEFAULT 0,
    tracking_mode   TEXT NOT NULL CHECK (tracking_mode IN ('quantity', 'serial')),
    warranty_months INTEGER NOT NULL DEFAULT 0,
    stock_qty       INTEGER NOT NULL DEFAULT 0,
    min_stock_qty   INTEGER NOT NULL DEFAULT 0,
    is_active       INTEGER NOT NULL DEFAULT 1,
    specs           TEXT NOT NULL DEFAULT '{}'
  );
  CREATE UNIQUE INDEX products_sku_uq ON products(sku) WHERE deleted_at IS NULL;
  CREATE UNIQUE INDEX products_barcode_uq ON products(barcode) WHERE deleted_at IS NULL AND barcode IS NOT NULL;
  CREATE INDEX products_category_idx ON products(category_id);

  CREATE TABLE product_serials (${SYNC_COLUMNS},
    product_id  TEXT NOT NULL REFERENCES products(id),
    serial      TEXT NOT NULL,
    status      TEXT NOT NULL,
    cost_price  INTEGER NOT NULL DEFAULT 0,
    received_at TEXT NOT NULL,
    order_id    TEXT
  );
  CREATE UNIQUE INDEX product_serials_serial_uq ON product_serials(product_id, serial) WHERE deleted_at IS NULL;

  CREATE TABLE stock_movements (${SYNC_COLUMNS},
    product_id  TEXT NOT NULL REFERENCES products(id),
    serial_id   TEXT REFERENCES product_serials(id),
    type        TEXT NOT NULL,
    qty_change  INTEGER NOT NULL,
    unit_cost   INTEGER NOT NULL DEFAULT 0,
    ref_id      TEXT,
    note        TEXT
  );
  CREATE INDEX stock_movements_product_idx ON stock_movements(product_id);
  `,
];
