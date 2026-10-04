-- 025: Danh mục thiết bị & vật tư — ảnh, vật tư bán theo số lượng (giấy in nhiệt, tem nhãn, phụ kiện).
--   tracking = 'serial'   : máy có serial, kho tính theo bảng devices (như cũ)
--   tracking = 'quantity' : vật tư tiêu hao, kho tính bằng stock_qty, xuất nhập ghi supply_moves

ALTER TABLE device_models DROP CONSTRAINT device_models_type_check;
ALTER TABLE device_models ADD CONSTRAINT device_models_type_check CHECK (type IN (
  'printer_k80', 'printer_label', 'scanner', 'cash_drawer', 'pos_pc', 'display', 'iot', 'other',
  'paper', 'label_paper', 'accessory'));

ALTER TABLE device_models ADD COLUMN tracking TEXT NOT NULL DEFAULT 'serial' CHECK (tracking IN ('serial', 'quantity'));
ALTER TABLE device_models ADD COLUMN unit TEXT NOT NULL DEFAULT 'cái';
ALTER TABLE device_models ADD COLUMN stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0);
-- Tên file ảnh trong UPLOADS_DIR/device-models/ (null = chưa có ảnh)
ALTER TABLE device_models ADD COLUMN image TEXT;
ALTER TABLE device_models ADD COLUMN description TEXT;

-- Xuất nhập vật tư: qty > 0 nhập kho, qty < 0 bán / xuất cho shop
CREATE TABLE supply_moves (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id   UUID NOT NULL REFERENCES device_models(id),
  tenant_id  UUID REFERENCES tenants(id),
  kind       TEXT NOT NULL CHECK (kind IN ('stock_in', 'sale', 'adjust')),
  qty        INT NOT NULL CHECK (qty <> 0),
  unit_price BIGINT NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  invoice_id UUID REFERENCES invoices(id),
  note       TEXT,
  actor_id   UUID REFERENCES admin_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX supply_moves_model_idx ON supply_moves(model_id, created_at DESC);
CREATE INDEX supply_moves_tenant_idx ON supply_moves(tenant_id, created_at DESC) WHERE tenant_id IS NOT NULL;

-- Cổng chủ shop chỉ thấy vật tư shop mình đã mua; nhập kho (tenant_id NULL) chỉ Admin thấy
ALTER TABLE supply_moves ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON supply_moves TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT ON supply_moves TO :app_user;
