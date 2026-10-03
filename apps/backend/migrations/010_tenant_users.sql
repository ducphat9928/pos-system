-- 010: Tài khoản cổng chủ shop (bước H). Admin tạo, chủ shop đăng nhập web xem gói, hoá đơn, máy, thiết bị, báo cáo.
-- Đăng nhập tra theo email trước khi biết shop → không bật RLS (giống activation_codes); mọi dữ liệu shop đọc qua withTenant.

CREATE TABLE tenant_users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  name          TEXT NOT NULL,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  -- Mật khẩu tạm do Admin cấp → bắt đổi ở lần đăng nhập đầu
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_by    UUID REFERENCES admin_users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tenant_users_email_uq ON tenant_users(lower(email));
CREATE INDEX tenant_users_tenant_idx ON tenant_users(tenant_id);
CREATE TRIGGER tenant_users_updated BEFORE UPDATE ON tenant_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE ON tenant_users TO :app_user;
