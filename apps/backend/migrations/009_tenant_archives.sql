-- 009: Lưu trữ lạnh dữ liệu cloud của shop `archived` (H+180, ADMIN_PLAN mục 11.2).
-- Chỉ bản sao trên cloud: dữ liệu trên máy shop không bao giờ bị xoá. Giữ 24 tháng, gia hạn là khôi phục.

CREATE TABLE tenant_archives (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  row_count   INT NOT NULL,
  raw_bytes   BIGINT NOT NULL,          -- trước khi nén
  payload     BYTEA NOT NULL,           -- gzip(JSON các dòng sync_records)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 months',
  restored_at TIMESTAMPTZ
);
CREATE INDEX tenant_archives_tenant_idx ON tenant_archives(tenant_id, created_at DESC);

ALTER TABLE tenant_archives ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_only ON tenant_archives TO :app_user
  USING (current_setting('app.is_admin', true) = 'on')
  WITH CHECK (current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_archives TO :app_user;
