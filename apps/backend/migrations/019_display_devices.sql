-- 019: Màn hình khách / hộp QR (thiết bị quầy) đã ghép với từng máy POS — để chủ shop quản lý:
-- xem danh sách, đặt tên, biết đang kết nối hay không, gỡ thiết bị (token của thiết bị bị gỡ không dùng được nữa).
CREATE TABLE display_devices (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installation_id  UUID NOT NULL REFERENCES pos_installations(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ,
  revoked_at       TIMESTAMPTZ
);
CREATE INDEX display_devices_installation_idx ON display_devices(installation_id) WHERE revoked_at IS NULL;
ALTER TABLE display_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON display_devices TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
GRANT SELECT, INSERT, UPDATE ON display_devices TO :app_user;
