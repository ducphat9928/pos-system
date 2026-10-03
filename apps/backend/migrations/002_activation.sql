-- 002: Mã kích hoạt máy POS (dùng một lần, hết hạn) — ADMIN_PLAN mục 5.3.
-- Chỉ lưu SHA-256 của mã: lộ database cũng không dùng được mã còn hiệu lực.

CREATE TABLE activation_codes (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id),
  code_hash             TEXT NOT NULL UNIQUE,
  code_hint             TEXT NOT NULL,          -- 4 ký tự cuối để Admin nhận ra mã
  created_by            UUID REFERENCES admin_users(id),
  expires_at            TIMESTAMPTZ NOT NULL,
  used_at               TIMESTAMPTZ,
  used_by_installation  UUID REFERENCES pos_installations(id),
  revoked_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activation_codes_tenant_idx ON activation_codes(tenant_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON activation_codes TO :app_user;
