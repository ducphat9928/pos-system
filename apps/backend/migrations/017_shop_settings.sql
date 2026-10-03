-- 017: Thông tin cửa hàng dùng chung giữa các máy (bước M3b): tên / SĐT / địa chỉ in bill, tài khoản nhận chuyển khoản.
-- Trước đây mỗi máy POS lưu riêng (bảng settings của SQLite) — máy mới (điện thoại) phải nhập lại.
-- Bản sửa sau cùng thắng (updated_at do máy ghi).
CREATE TABLE tenant_shop_settings (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL,
  device_id   TEXT NOT NULL
);
ALTER TABLE tenant_shop_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_shop_settings TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
GRANT SELECT, INSERT, UPDATE ON tenant_shop_settings TO :app_user;
