-- 008: Đồng bộ dữ liệu máy POS lên cloud (bước H, ADMIN_PLAN mục 5.2).
-- Lưu nguyên dòng SQLite của desktop dạng JSONB theo (shop, bảng, id) — không cần đổi schema backend
-- mỗi khi desktop thêm cột. Ghi đè theo updated_at (bản mới hơn thắng), seq tăng dần làm con trỏ kéo về.

CREATE SEQUENCE sync_seq;

CREATE TABLE sync_records (
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity      TEXT NOT NULL CHECK (entity IN ('categories', 'products', 'product_serials', 'stock_movements', 'staff',
                                              'customers', 'orders', 'order_items', 'payments', 'cash_entries')),
  id          TEXT NOT NULL,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL,
  version     INT NOT NULL,
  deleted_at  TIMESTAMPTZ,
  device_id   TEXT NOT NULL,           -- máy ghi bản này (máy đó không cần kéo lại)
  seq         BIGINT NOT NULL DEFAULT nextval('sync_seq'),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, entity, id)
);
CREATE INDEX sync_records_pull_idx ON sync_records(tenant_id, seq);
-- Báo cáo cổng chủ shop: đơn theo ngày
CREATE INDEX sync_records_orders_idx ON sync_records(tenant_id, ((data->>'created_at'))) WHERE entity = 'orders';

ALTER TABLE sync_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sync_records TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON sync_records TO :app_user;
GRANT USAGE ON SEQUENCE sync_seq TO :app_user;
