-- 016: Đăng nhập bằng Zalo (bước Z1, docs/MOBILE_ZALO_PLAN.md).
-- Các bảng hệ thống, KHÔNG bật RLS: tra theo state / ticket / id Zalo trước khi biết người dùng thuộc shop nào.

-- Cấu hình chung do Admin chỉnh trong web (không cần sửa .env): key 'zalo_login' = { admin|portal|pos|tech: { enabled, appId, secret (đã mã hoá) } }
CREATE TABLE system_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  UUID REFERENCES admin_users(id) ON DELETE SET NULL
);
GRANT SELECT, INSERT, UPDATE ON system_settings TO :app_user;

-- Tài khoản Zalo đã liên kết. Mỗi ứng dụng (Web Admin, Cổng chủ shop, App bán hàng, Kỹ thuật viên) cấu hình
-- một ứng dụng Zalo riêng → id người dùng Zalo theo từng ứng dụng, nên liên kết cũng theo từng ứng dụng.
CREATE TABLE oauth_identities (
  id                BIGSERIAL PRIMARY KEY,
  provider          TEXT NOT NULL CHECK (provider IN ('zalo')),
  app               TEXT NOT NULL CHECK (app IN ('admin', 'portal', 'pos', 'tech')),
  provider_user_id  TEXT NOT NULL,
  admin_user_id     UUID REFERENCES admin_users(id) ON DELETE CASCADE,
  tenant_user_id    UUID REFERENCES tenant_users(id) ON DELETE CASCADE,
  display_name      TEXT,
  avatar_url        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at     TIMESTAMPTZ,
  CHECK ((admin_user_id IS NULL) <> (tenant_user_id IS NULL)),
  UNIQUE (provider, app, provider_user_id)
);
CREATE UNIQUE INDEX oauth_identities_admin_uq ON oauth_identities (provider, app, admin_user_id) WHERE admin_user_id IS NOT NULL;
CREATE UNIQUE INDEX oauth_identities_tenant_uq ON oauth_identities (provider, app, tenant_user_id) WHERE tenant_user_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_identities TO :app_user;
GRANT USAGE ON SEQUENCE oauth_identities_id_seq TO :app_user;

-- Phiên đăng nhập đang dở: state + PKCE verifier (10 phút); xong bước Zalo thì đổi sang ticket dùng một lần (2 phút)
-- để trang web / app lấy kết quả — token không bao giờ nằm trên URL.
CREATE TABLE oauth_flows (
  state                TEXT PRIMARY KEY,
  provider             TEXT NOT NULL DEFAULT 'zalo',
  app                  TEXT NOT NULL,
  code_verifier        TEXT NOT NULL,
  return_to            TEXT NOT NULL,
  link_admin_user_id   UUID REFERENCES admin_users(id) ON DELETE CASCADE,
  link_tenant_user_id  UUID REFERENCES tenant_users(id) ON DELETE CASCADE,
  device               JSONB,                -- app bán hàng: thông tin máy để cấp license lúc đổi ticket
  ticket               TEXT UNIQUE,
  result               JSONB,                -- { adminUserId } | { tenantUserId } sau khi Zalo xác nhận
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL
);
CREATE INDEX oauth_flows_expires_idx ON oauth_flows (expires_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_flows TO :app_user;
