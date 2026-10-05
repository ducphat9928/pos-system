-- 030: Mạng của cửa hàng — thu ngân chỉ đăng nhập app bán hàng khi đang ở một trong các mạng này (IP công cộng).
-- Mạng đầu tiên tự lưu khi kích hoạt máy bán hàng (mã kích hoạt / chủ shop đăng nhập); chủ shop thêm / xoá ở cổng.
-- ip: IPv4 đầy đủ, IPv6 lưu theo dải /64 (nhà mạng cấp cả dải cho một modem) — xem src/license/network.ts.
CREATE TABLE tenant_networks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ip          TEXT NOT NULL,
  label       TEXT,
  source      TEXT NOT NULL CHECK (source IN ('setup', 'portal')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, ip)
);
ALTER TABLE tenant_networks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_networks TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
GRANT SELECT, INSERT, DELETE ON tenant_networks TO :app_user;
