-- 001: Lõi Admin — tài khoản admin, cửa hàng (tenant), gói cước, đăng ký gói, máy POS, nhật ký.
-- Quy ước (docs/ADMIN_PLAN.md mục 4): tiền = BIGINT VND, thời gian = TIMESTAMPTZ, khoá = UUID.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------- Tài khoản Admin ----------
CREATE TABLE admin_users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('super_admin', 'technician')),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER admin_users_updated BEFORE UPDATE ON admin_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Cửa hàng ----------
CREATE TABLE tenants (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{3,16}$'),
  name             TEXT NOT NULL,
  owner_name       TEXT,
  phone            TEXT,
  email            TEXT,
  address          TEXT,
  province         TEXT,
  status           TEXT NOT NULL DEFAULT 'lead' CHECK (status IN
                     ('lead', 'trial', 'active', 'overdue_grace', 'soft_locked', 'suspended', 'archived', 'cancelled')),
  assigned_tech_id UUID REFERENCES admin_users(id),
  note             TEXT,
  tags             TEXT[] NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tenants_status_idx ON tenants(status);
CREATE TRIGGER tenants_updated BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Gói cước ----------
CREATE TABLE plans (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,32}$'),
  name             TEXT NOT NULL,
  description      TEXT,
  vertical         TEXT NOT NULL CHECK (vertical IN ('retail', 'fnb')),
  price_monthly    BIGINT NOT NULL CHECK (price_monthly >= 0),
  price_semiannual BIGINT NOT NULL CHECK (price_semiannual >= 0),
  price_yearly     BIGINT NOT NULL CHECK (price_yearly >= 0),
  limits           JSONB NOT NULL DEFAULT '{}',
  features         JSONB NOT NULL DEFAULT '{}',
  is_public        BOOLEAN NOT NULL DEFAULT true,
  sort_order       INT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER plans_updated BEFORE UPDATE ON plans FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Đăng ký gói của từng shop ----------
CREATE TABLE subscriptions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES tenants(id),
  plan_id              UUID NOT NULL REFERENCES plans(id),
  billing_cycle        TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'semiannual', 'yearly')),
  price                BIGINT NOT NULL CHECK (price >= 0),  -- chụp giá lúc ký, đổi bảng giá không ảnh hưởng
  status               TEXT NOT NULL CHECK (status IN ('trial', 'active', 'cancelled')),
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end   TIMESTAMPTZ NOT NULL,
  cancelled_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (current_period_end > current_period_start)
);
-- Mỗi shop tối đa một gói đang hiệu lực.
CREATE UNIQUE INDEX subscriptions_one_live_uq ON subscriptions(tenant_id) WHERE status <> 'cancelled';
CREATE INDEX subscriptions_period_end_idx ON subscriptions(current_period_end) WHERE status <> 'cancelled';
CREATE TRIGGER subscriptions_updated BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Máy cài POS desktop (dữ liệu THEO CỬA HÀNG → bật RLS) ----------
CREATE TABLE pos_installations (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id),
  device_id    UUID NOT NULL,           -- device_id desktop tự sinh (bảng settings)
  machine_name TEXT,
  app_version  TEXT,
  os           TEXT,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, device_id)
);
CREATE INDEX pos_installations_tenant_idx ON pos_installations(tenant_id, last_seen_at);
CREATE TRIGGER pos_installations_updated BEFORE UPDATE ON pos_installations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Nhật ký thao tác (liên quan tiền / quyền) ----------
CREATE TABLE audit_logs (
  id         BIGSERIAL PRIMARY KEY,
  actor_id   UUID REFERENCES admin_users(id),
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  data       JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity, entity_id);

-- ---------- Quyền cho role backend ----------
GRANT USAGE ON SCHEMA public TO :app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON admin_users, tenants, plans, subscriptions, pos_installations TO :app_user;
GRANT SELECT, INSERT ON audit_logs TO :app_user;
GRANT USAGE ON SEQUENCE audit_logs_id_seq TO :app_user;

-- ---------- Row-Level Security: mẫu cho mọi bảng dữ liệu theo cửa hàng ----------
-- withTenant() đặt app.tenant_id → chỉ thấy dữ liệu shop đó.
-- withAdmin()  đặt app.is_admin   → thấy mọi shop.
-- Không đặt gì → không thấy dòng nào (lỡ quên lọc cũng không lộ dữ liệu).
ALTER TABLE pos_installations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_installations TO :app_user
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR current_setting('app.is_admin', true) = 'on'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR current_setting('app.is_admin', true) = 'on'
  );
