-- 027: Khách đăng ký từ trang giới thiệu (dùng thử / nhận báo giá / tư vấn) — mỗi lần gửi form là một dòng.
-- Admin chăm sóc theo trạng thái: new → contacted (đã tư vấn) → waiting (chờ chốt) → won (đã chốt) / lost (không chốt).
-- Dữ liệu của nhà cung cấp (chưa thuộc shop nào) → không bật RLS, chỉ API Admin đọc.
CREATE TABLE leads (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  shop_name   TEXT,
  address     TEXT,
  shop_type   TEXT,                                -- shop-types.ts (cafe, petshop…) — khách tự chọn, có thể trống
  need        TEXT NOT NULL DEFAULT 'trial' CHECK (need IN ('trial', 'quote', 'consult')),
  message     TEXT,
  source      TEXT,                                -- trang khách gửi form (/, /thiet-bi…)
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'waiting', 'won', 'lost')),
  admin_note  TEXT,
  tenant_id   UUID REFERENCES tenants(id) ON DELETE SET NULL,   -- shop đã tạo từ khách này
  ip          TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX leads_status_idx ON leads(status, created_at DESC);
CREATE INDEX leads_phone_idx ON leads(phone);
CREATE TRIGGER leads_updated BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Lịch sử chăm sóc: đổi trạng thái / ghi chú
CREATE TABLE lead_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id     UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT,
  note        TEXT,
  actor_id    UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX lead_events_lead_idx ON lead_events(lead_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON leads TO :app_user;
GRANT SELECT, INSERT ON lead_events TO :app_user;
