-- 028: Hồ sơ nhà cung cấp (thông tin liên hệ hiển thị khắp nơi) + báo cáo sự cố — chủ shop gửi từ Cổng chủ cửa hàng / app bán hàng (kèm thông tin kỹ thuật), Admin xử lý theo trạng thái.
-- new (mới) → in_progress (đang xử lý) → resolved (đã xử lý) → closed (đóng). Lịch sử ở incident_events.
CREATE TABLE incidents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code          TEXT NOT NULL UNIQUE,                 -- SC + yyMMdd + 3 số, đọc qua điện thoại
  tenant_id     UUID REFERENCES tenants(id) ON DELETE SET NULL,
  source        TEXT NOT NULL CHECK (source IN ('portal', 'desktop', 'mobile')),
  category      TEXT NOT NULL CHECK (category IN ('printer', 'payment', 'sync', 'app', 'device', 'billing', 'other')),
  severity      TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('low', 'normal', 'urgent')),
  description   TEXT NOT NULL,
  contact_name  TEXT,
  contact_phone TEXT,
  -- Thông tin kỹ thuật app tự gửi kèm: phiên bản, máy, lỗi vừa gặp, vài dòng log cuối…
  context       JSONB NOT NULL DEFAULT '{}',
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'resolved', 'closed')),
  assigned_to   UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  admin_note    TEXT,
  resolved_at   TIMESTAMPTZ,
  created_by    UUID REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX incidents_status_idx ON incidents(status, created_at DESC);
CREATE INDEX incidents_tenant_idx ON incidents(tenant_id, created_at DESC);
CREATE TRIGGER incidents_updated BEFORE UPDATE ON incidents FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE incident_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  tenant_id   UUID REFERENCES tenants(id) ON DELETE SET NULL,
  from_status TEXT,
  to_status   TEXT,
  note        TEXT,
  -- Ghi chú cho chủ shop xem (true) hay chỉ nội bộ Admin (false)
  public      BOOLEAN NOT NULL DEFAULT false,
  actor_id    UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX incident_events_idx ON incident_events(incident_id, created_at DESC);

-- Chủ shop chỉ thấy sự cố của shop mình (cổng chủ shop đọc qua withTenant); Admin thấy hết
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON incidents TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
ALTER TABLE incident_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON incident_events TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE ON incidents TO :app_user;
GRANT SELECT, INSERT ON incident_events TO :app_user;

-- Hồ sơ nhà cung cấp: một dòng duy nhất, Admin sửa ở "Hồ sơ nhà cung cấp". Landing page, Cổng chủ shop, app bán hàng,
-- trang lỗi / form lỗi đều đọc từ đây (GET /public/support) — sửa một lần, mọi nơi cập nhật theo.
CREATE TABLE provider_profile (
  id          BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  name        TEXT,            -- tên hiển thị / công ty
  phone       TEXT,            -- hotline
  zalo        TEXT,            -- số Zalo hoặc link zalo.me
  email       TEXT,
  address     TEXT,
  website     TEXT,
  facebook    TEXT,
  hours       TEXT,            -- giờ hỗ trợ
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  UUID REFERENCES admin_users(id) ON DELETE SET NULL
);
INSERT INTO provider_profile (id, hours) VALUES (true, '8:00 – 21:00 hằng ngày');
CREATE TRIGGER provider_profile_updated BEFORE UPDATE ON provider_profile FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, UPDATE ON provider_profile TO :app_user;
