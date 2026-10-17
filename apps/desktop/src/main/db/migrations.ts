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

  // 2 — nhân viên, khách hàng, đơn hàng, thanh toán
  `
  CREATE TABLE staff (${SYNC_COLUMNS},
    name      TEXT NOT NULL,
    username  TEXT NOT NULL,
    role      TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier', 'technician')),
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX staff_username_uq ON staff(username) WHERE deleted_at IS NULL;

  CREATE TABLE customers (${SYNC_COLUMNS},
    name    TEXT NOT NULL,
    phone   TEXT,
    email   TEXT,
    address TEXT,
    note    TEXT
  );
  CREATE UNIQUE INDEX customers_phone_uq ON customers(phone) WHERE deleted_at IS NULL AND phone IS NOT NULL;

  CREATE TABLE orders (${SYNC_COLUMNS},
    code        TEXT NOT NULL,
    customer_id TEXT REFERENCES customers(id),
    staff_id    TEXT NOT NULL REFERENCES staff(id),
    status      TEXT NOT NULL CHECK (status IN ('draft', 'pending_payment', 'paid', 'cancelled', 'refunded')),
    subtotal    INTEGER NOT NULL,
    discount    INTEGER NOT NULL DEFAULT 0,
    total       INTEGER NOT NULL,
    paid_amount INTEGER NOT NULL DEFAULT 0,
    note        TEXT,
    paid_at     TEXT
  );
  CREATE UNIQUE INDEX orders_code_uq ON orders(code);
  CREATE INDEX orders_created_idx ON orders(created_at);
  CREATE INDEX orders_customer_idx ON orders(customer_id);

  CREATE TABLE order_items (${SYNC_COLUMNS},
    order_id        TEXT NOT NULL REFERENCES orders(id),
    product_id      TEXT NOT NULL REFERENCES products(id),
    product_name    TEXT NOT NULL,
    serial_id       TEXT REFERENCES product_serials(id),
    qty             INTEGER NOT NULL,
    unit_price      INTEGER NOT NULL,
    discount        INTEGER NOT NULL DEFAULT 0,
    line_total      INTEGER NOT NULL,
    warranty_months INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX order_items_order_idx ON order_items(order_id);

  CREATE TABLE payments (${SYNC_COLUMNS},
    order_id     TEXT NOT NULL REFERENCES orders(id),
    method       TEXT NOT NULL CHECK (method IN ('cash', 'vietqr', 'card')),
    amount       INTEGER NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
    bank_txn_id  TEXT,
    confirmed_at TEXT
  );
  CREATE INDEX payments_order_idx ON payments(order_id);
  `,

  // 3 — sổ thu chi (phiếu nhập tay; tiền bán hàng lấy từ payments)
  `
  CREATE TABLE cash_entries (${SYNC_COLUMNS},
    type        TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    amount      INTEGER NOT NULL CHECK (amount > 0),
    category    TEXT NOT NULL,
    method      TEXT NOT NULL CHECK (method IN ('cash', 'bank')),
    note        TEXT,
    occurred_at TEXT NOT NULL,
    staff_id    TEXT NOT NULL REFERENCES staff(id)
  );
  CREATE INDEX cash_entries_occurred_idx ON cash_entries(occurred_at);
  `,

  // 4 — gộp dữ liệu trùng khoá khi đồng bộ (bước M): id bản bị gộp → id bản gốc
  `
  CREATE TABLE sync_aliases (
    entity    TEXT NOT NULL,
    from_id   TEXT NOT NULL,
    to_id     TEXT NOT NULL,
    label     TEXT,
    merged_at TEXT NOT NULL,
    PRIMARY KEY (entity, from_id)
  );
  CREATE INDEX sync_aliases_merged_idx ON sync_aliases(merged_at);
  `,

  // 5 — lô / hạn dùng (bước J): số lượng mỗi lô = tổng stock_movements.batch_id
  `
  ALTER TABLE products ADD COLUMN track_batches INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE product_batches (${SYNC_COLUMNS},
    product_id  TEXT NOT NULL REFERENCES products(id),
    batch_no    TEXT,
    expiry_date TEXT NOT NULL,
    cost_price  INTEGER NOT NULL DEFAULT 0,
    received_at TEXT NOT NULL
  );
  CREATE INDEX product_batches_product_idx ON product_batches(product_id, expiry_date);

  ALTER TABLE stock_movements ADD COLUMN batch_id TEXT REFERENCES product_batches(id);
  CREATE INDEX stock_movements_batch_idx ON stock_movements(batch_id) WHERE batch_id IS NOT NULL;
  `,

  // 6 — ảnh sản phẩm (bước V): tên file <sha256>.webp trong <userData>/product-images
  `
  ALTER TABLE products ADD COLUMN image TEXT;
  `,

  // 7 — dịch vụ không trừ kho + ghim "Chọn nhanh" (bước S)
  `
  ALTER TABLE products ADD COLUMN is_service INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE products ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
  `,

  // 8 — trả hàng (bước T): phiếu trả + dòng trả; hoàn kho qua stock_movements (type return, ref_id = phiếu trả)
  `
  CREATE TABLE order_returns (${SYNC_COLUMNS},
    order_id      TEXT NOT NULL REFERENCES orders(id),
    code          TEXT NOT NULL,
    refund_amount INTEGER NOT NULL DEFAULT 0,
    refund_method TEXT NOT NULL CHECK (refund_method IN ('cash', 'bank', 'none')),
    restock       INTEGER NOT NULL DEFAULT 1,
    reason        TEXT,
    staff_id      TEXT NOT NULL REFERENCES staff(id)
  );
  CREATE INDEX order_returns_order_idx ON order_returns(order_id);
  CREATE INDEX order_returns_created_idx ON order_returns(created_at);

  CREATE TABLE order_return_items (${SYNC_COLUMNS},
    return_id     TEXT NOT NULL REFERENCES order_returns(id),
    order_item_id TEXT NOT NULL REFERENCES order_items(id),
    product_id    TEXT NOT NULL REFERENCES products(id),
    qty           INTEGER NOT NULL,
    refund_amount INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX order_return_items_return_idx ON order_return_items(return_id);
  `,

  // 9 — bàn / phòng + đơn mở tại bàn (bước I1): đơn draft có table_id = bàn đang phục vụ, trừ kho khi thanh toán
  `
  CREATE TABLE dining_tables (${SYNC_COLUMNS},
    name       TEXT NOT NULL,
    area       TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX dining_tables_name_uq ON dining_tables(name) WHERE deleted_at IS NULL;

  ALTER TABLE orders ADD COLUMN table_id TEXT REFERENCES dining_tables(id);
  CREATE INDEX orders_table_open_idx ON orders(table_id) WHERE table_id IS NOT NULL AND status IN ('draft', 'pending_payment');

  ALTER TABLE order_items ADD COLUMN note TEXT;
  ALTER TABLE order_items ADD COLUMN kitchen_sent_at TEXT;
  `,

  // 10 — phiếu thu chi của thu ngân chờ chủ shop duyệt; phiếu cũ / chủ shop lập = đã duyệt
  `
  ALTER TABLE cash_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending', 'rejected'));
  ALTER TABLE cash_entries ADD COLUMN requested_by TEXT;
  ALTER TABLE cash_entries ADD COLUMN reviewed_by TEXT;
  ALTER TABLE cash_entries ADD COLUMN reviewed_at TEXT;
  ALTER TABLE cash_entries ADD COLUMN review_note TEXT;
  `,

  // 11 — tính tiền theo giờ: bảng giá gắn vào bàn / phòng, phiên tính giờ gắn vào đơn đang mở của bàn.
  // Dừng giờ → tiền thành một dòng đơn (order_items.time_session_id), không gửi bếp.
  `
  CREATE TABLE time_rates (${SYNC_COLUMNS},
    name           TEXT NOT NULL,
    product_id     TEXT NOT NULL REFERENCES products(id),
    price_per_hour INTEGER NOT NULL,
    block_minutes  INTEGER NOT NULL DEFAULT 1,
    min_minutes    INTEGER NOT NULL DEFAULT 0,
    windows        TEXT NOT NULL DEFAULT '[]',
    is_active      INTEGER NOT NULL DEFAULT 1
  );
  ALTER TABLE dining_tables ADD COLUMN time_rate_id TEXT REFERENCES time_rates(id);

  CREATE TABLE time_sessions (${SYNC_COLUMNS},
    order_id      TEXT NOT NULL REFERENCES orders(id),
    table_id      TEXT NOT NULL REFERENCES dining_tables(id),
    rate_id       TEXT NOT NULL REFERENCES time_rates(id),
    started_at    TEXT NOT NULL,
    ended_at      TEXT,
    pauses        TEXT NOT NULL DEFAULT '[]',
    amount        INTEGER,
    order_item_id TEXT
  );
  CREATE INDEX time_sessions_order_idx ON time_sessions(order_id);
  CREATE INDEX time_sessions_running_idx ON time_sessions(table_id) WHERE ended_at IS NULL AND deleted_at IS NULL;

  ALTER TABLE order_items ADD COLUMN time_session_id TEXT;
  `,

  // 12 — đặt chỗ / lịch hẹn: giữ bàn / phòng / ghế, nhân viên làm, tiền cọc (phiếu thu ở sổ thu chi).
  // Khách tới → mở đơn ở bàn (order_id); thanh toán tiền mặt thì trừ cọc (deposit_settled).
  `
  CREATE TABLE reservations (${SYNC_COLUMNS},
    customer_id      TEXT REFERENCES customers(id),
    customer_name    TEXT NOT NULL,
    phone            TEXT,
    table_id         TEXT REFERENCES dining_tables(id),
    staff_name       TEXT,
    service          TEXT,
    start_at         TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    party_size       INTEGER NOT NULL DEFAULT 1,
    deposit          INTEGER NOT NULL DEFAULT 0,
    deposit_method   TEXT CHECK (deposit_method IN ('cash', 'bank')),
    deposit_settled  INTEGER NOT NULL DEFAULT 0,
    note             TEXT,
    status           TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'arrived', 'cancelled', 'no_show')),
    order_id         TEXT REFERENCES orders(id)
  );
  CREATE INDEX reservations_start_idx ON reservations(start_at);
  CREATE INDEX reservations_order_idx ON reservations(order_id) WHERE order_id IS NOT NULL;
  `,

  // 13 — tuỳ chọn món (size, topping, mức đường…): nhóm gắn cho danh mục / từng món (JSON id),
  // lựa chọn lưu JSON trong nhóm; dòng đơn chụp lại tuỳ chọn đã chọn (order_items.options, giá đã cộng vào unit_price).
  `
  CREATE TABLE option_groups (${SYNC_COLUMNS},
    name         TEXT NOT NULL,
    required     INTEGER NOT NULL DEFAULT 0,
    multiple     INTEGER NOT NULL DEFAULT 0,
    max_select   INTEGER NOT NULL DEFAULT 0,
    options      TEXT NOT NULL DEFAULT '[]',
    category_ids TEXT NOT NULL DEFAULT '[]',
    product_ids  TEXT NOT NULL DEFAULT '[]',
    sort_order   INTEGER NOT NULL DEFAULT 0,
    is_active    INTEGER NOT NULL DEFAULT 1
  );

  ALTER TABLE order_items ADD COLUMN options TEXT;
  `,

  // 14 — cảnh báo hạn dùng riêng từng sản phẩm (NULL = theo cài đặt chung của shop)
  `
  ALTER TABLE products ADD COLUMN expiry_warn_days INTEGER;
  `,

  // 15 — khách hàng thân thiết: sổ điểm (mỗi lần cộng / trừ một dòng, điểm hiện có = tổng) + mã thẻ thành viên.
  // member_code tính từ id khách (repos/loyalty.ts) nên máy nào cũng ra cùng một mã.
  `
  CREATE TABLE loyalty_points (${SYNC_COLUMNS},
    customer_id TEXT NOT NULL REFERENCES customers(id),
    order_id    TEXT REFERENCES orders(id),
    type        TEXT NOT NULL CHECK (type IN ('earn', 'redeem', 'cancel', 'return', 'adjust')),
    points      INTEGER NOT NULL,
    amount      INTEGER NOT NULL DEFAULT 0,
    note        TEXT,
    staff_id    TEXT
  );
  CREATE INDEX loyalty_points_customer_idx ON loyalty_points(customer_id);
  CREATE INDEX loyalty_points_order_idx ON loyalty_points(order_id) WHERE order_id IS NOT NULL;

  ALTER TABLE customers ADD COLUMN member_code TEXT;
  CREATE INDEX customers_member_code_idx ON customers(member_code);
  `,

  // 16 — voucher / mã giảm giá. Số lượt đã dùng = số đơn (đã thanh toán / chờ chuyển khoản) có voucher_id,
  // nên không cần cột đếm (nhiều máy cùng bán vẫn đúng sau đồng bộ). Tiền voucher đã gộp trong orders.discount.
  `
  CREATE TABLE vouchers (${SYNC_COLUMNS},
    code         TEXT NOT NULL,
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('amount', 'percent')),
    value        INTEGER NOT NULL,
    max_discount INTEGER NOT NULL DEFAULT 0,
    min_order    INTEGER NOT NULL DEFAULT 0,
    starts_on    TEXT,
    ends_on      TEXT,
    usage_limit  INTEGER NOT NULL DEFAULT 1,
    customer_id  TEXT REFERENCES customers(id),
    batch        TEXT,
    is_active    INTEGER NOT NULL DEFAULT 1,
    note         TEXT
  );
  CREATE UNIQUE INDEX vouchers_code_uq ON vouchers(code) WHERE deleted_at IS NULL;
  CREATE INDEX vouchers_customer_idx ON vouchers(customer_id) WHERE customer_id IS NOT NULL;

  ALTER TABLE orders ADD COLUMN voucher_id TEXT REFERENCES vouchers(id);
  ALTER TABLE orders ADD COLUMN voucher_discount INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX orders_voucher_idx ON orders(voucher_id) WHERE voucher_id IS NOT NULL;
  `,

  // Kiểm kho: lý do của phiếu điều chỉnh (count / damaged / lost / expired / other) — báo cáo hao hụt theo lý do
  `
  ALTER TABLE stock_movements ADD COLUMN reason TEXT;
  `,
];
